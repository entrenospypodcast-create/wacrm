-- Acceso limitado del bot de WhatsApp a la agenda de la clínica.
-- Va en la base de datos de la PLATAFORMA (odonto-san-fer-pro), no en la del CRM.
--
-- El bot solo puede llamar a dos funciones, y siempre con su clave:
--   bot_horas_libres: fechas y horas libres. No devuelve turnos ni pacientes.
--   bot_reservar:     crea un turno SIN confirmar. No cambia ni borra nada.
-- No modifica ninguna tabla ni permiso existente. Para quitarlo todo:
--   drop function public.bot_horas_libres(text, text);
--   drop function public.bot_reservar(text, date, text, text, text, text);
--   drop schema bot_privado cascade;
begin;

create schema bot_privado;
revoke all on schema bot_privado from public;

-- Se guarda solo la huella de la clave. Sin fila, nadie puede entrar.
create table bot_privado.acceso (
  unica boolean primary key default true check (unica),
  huella bytea not null
);

-- Días en que el bot no ofrece turnos. El personal sigue pudiendo agendar.
create table bot_privado.dias_cerrados (fecha date primary key, motivo text not null);
insert into bot_privado.dias_cerrados values
  ('2027-01-01', 'Año Nuevo'), ('2027-03-01', 'Día de los Héroes'),
  ('2027-03-25', 'Jueves Santo'), ('2027-03-26', 'Viernes Santo'),
  ('2027-05-01', 'Día del Trabajador'), ('2027-05-14', 'Independencia'),
  ('2027-05-15', 'Independencia'), ('2027-06-12', 'Paz del Chaco'),
  ('2027-08-15', 'Fundación de Asunción'), ('2027-09-29', 'Boquerón'),
  ('2027-12-08', 'Virgen de Caacupé'), ('2027-12-25', 'Navidad');

-- Paraguay usa UTC-3 todo el año desde 2024. Fijo, para no depender de que el
-- servidor tenga actualizada la tabla de zonas horarias.
create function bot_privado.ahora() returns timestamp language sql stable set search_path = '' as
$$ select (now() at time zone 'UTC') - interval '3 hours' $$;

create function bot_privado.comprobar(p_clave text) returns void
language plpgsql stable set search_path = '' as $$
begin
  if not exists (
    select 1 from bot_privado.acceso
    where huella = sha256(convert_to(coalesce(p_clave, ''), 'UTF8'))
  ) then
    raise exception 'acceso denegado' using errcode = '28000';
  end if;
end $$;

create function bot_privado.minutos(p_hora text) returns int language sql immutable set search_path = '' as
$$ select split_part(p_hora, ':', 1)::int * 60 + split_part(p_hora, ':', 2)::int $$;

-- Misma regla que duracionDe() en la plataforma: la del catálogo, o 30 minutos.
create function bot_privado.duracion(p_tratamiento text) returns int
language plpgsql stable set search_path = '' as $$
declare v_catalogo jsonb; v_min int;
begin
  select valor::jsonb -> 'tratamientos' into v_catalogo
    from public.configuracion where clave = 'catalogo';
  if jsonb_typeof(v_catalogo) is distinct from 'array' then
    return case when p_tratamiento in
      ('Endodoncia', 'Blanqueamiento dental', 'Corona de zirconia', 'Prótesis completa')
      then 60 else 30 end;
  end if;
  select (t ->> 'min')::int into v_min
    from jsonb_array_elements(v_catalogo) with ordinality e(t, n)
    where t ->> 'nombre' = p_tratamiento order by n limit 1;
  return coalesce(nullif(v_min, 0), 30);
end $$;

-- Horas libres de hoy y los 20 días siguientes, con las reglas de la agenda:
-- bloques de 30 minutos, un solo consultorio y horarios especiales.
create function bot_privado.libres(p_tratamiento text) returns table (fecha date, hora text)
language sql stable set search_path = '' as $$
  with ahora as materialized (select bot_privado.ahora() as t, bot_privado.duracion(p_tratamiento) as dur),
  dias as materialized (
    select g::date as f from ahora, generate_series(t::date, t::date + 20, interval '1 day') g
    where not exists (select 1 from bot_privado.dias_cerrados c where c.fecha = g::date)
  ),
  bloques as materialized (
    select f, m from dias, generate_series(480,
      case extract(dow from f)::int when 0 then 0 when 6 then 750 else 1110 end, 30) m
    union
    select f, bot_privado.minutos(h.hora) from dias join public.horarios_extra h on h.fecha = f
  ),
  ocupados as materialized (
    select f, bot_privado.minutos(u.hora) as ini,
           bot_privado.minutos(u.hora) + bot_privado.duracion(u.tratamiento) as fin
    from dias join public.turnos u on u.fecha = f
  )
  select b.f, to_char(make_interval(mins => b.m), 'HH24:MI')
  from bloques b, ahora
  where b.f + make_interval(mins => b.m) >= t + interval '60 minutes'
    -- El turno entero debe caber en horario de atención, no solo su inicio.
    and not exists (
      select 1 from generate_series(b.m, b.m + dur - 1, 30) x
      where not exists (select 1 from bloques b2 where b2.f = b.f and b2.m = x)
    )
    and not exists (
      select 1 from ocupados o where o.f = b.f and b.m < o.fin and o.ini < b.m + dur
    )
  order by 1, 2
$$;

create function public.bot_horas_libres(p_clave text, p_tratamiento text)
returns table (fecha date, hora text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform bot_privado.comprobar(p_clave);
  return query select l.fecha, l.hora from bot_privado.libres(p_tratamiento) l;
end $$;

-- Devuelve 'ok', 'ocupado' o 'limite' (ya tiene dos turnos pendientes de llegar).
create function public.bot_reservar(
  p_clave text, p_fecha date, p_hora text, p_paciente text, p_telefono text, p_tratamiento text
) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_telefono text := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
  v_origen text;
  -- Solo letras y signos propios de un nombre: el texto llega de un desconocido
  -- y la plataforma lo muestra en pantalla.
  v_paciente text := left(btrim(regexp_replace(regexp_replace(
    coalesce(p_paciente, ''), '[^[:alpha:]áéíóúüñãõçÁÉÍÓÚÜÑÃÕÇ .''-]', '', 'g'), '\s+', ' ', 'g')), 80);
  v_doctora text;
begin
  perform bot_privado.comprobar(p_clave);
  if length(v_telefono) not between 8 and 15 then
    raise exception 'teléfono no válido' using errcode = '22023';
  end if;
  if p_tratamiento is null or p_tratamiento not in
     ('Consulta y evaluación', 'Limpieza y profilaxis', 'Control de ortodoncia') then
    raise exception 'tratamiento no permitido' using errcode = '22023';
  end if;
  v_origen := 'WhatsApp +' || v_telefono;
  if v_paciente = '' then v_paciente := 'Paciente de WhatsApp'; end if;

  -- Los pedidos del bot pasan de a uno, para que dos no tomen horas que se pisan.
  perform pg_advisory_xact_lock(hashtext('bot_reservar'));

  -- Un reintento del mismo pedido no crea otro turno.
  if exists (select 1 from public.turnos u
             where u.fecha = p_fecha and left(u.hora, 5) = p_hora and u.creado_por = v_origen) then
    return 'ok';
  end if;
  if (select count(*) from public.turnos u
      where u.creado_por = v_origen and u.fecha >= bot_privado.ahora()::date) >= 2 then
    return 'limite';
  end if;
  if not exists (select 1 from bot_privado.libres(p_tratamiento) l
                 where l.fecha = p_fecha and l.hora = p_hora) then
    return 'ocupado';
  end if;

  -- El nombre exacto con que figura hoy la doctora en el catálogo.
  select d into v_doctora
    from public.configuracion c, jsonb_array_elements_text(
      case when jsonb_typeof(c.valor::jsonb -> 'profesionales') = 'array'
           then c.valor::jsonb -> 'profesionales' else '[]'::jsonb end) d
    where c.clave = 'catalogo' and d ~* 'mor[ií]nigo' limit 1;

  insert into public.turnos (fecha, hora, paciente, tratamiento, doctora, confirmado, creado_por)
  values (p_fecha, p_hora, v_paciente, p_tratamiento, coalesce(v_doctora, 'Dra. Morinigo'), false, v_origen);
  return 'ok';
exception when unique_violation then
  return 'ocupado';
end $$;

revoke all on all functions in schema bot_privado from public;
revoke all on function public.bot_horas_libres(text, text) from public, authenticated;
revoke all on function public.bot_reservar(text, date, text, text, text, text) from public, authenticated;
grant execute on function public.bot_horas_libres(text, text) to anon;
grant execute on function public.bot_reservar(text, date, text, text, text, text) to anon;

commit;
