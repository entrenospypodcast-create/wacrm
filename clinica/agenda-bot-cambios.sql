-- Segunda parte del acceso del bot a la agenda: ver, cancelar y cambiar turnos.
-- Va en la base de la PLATAFORMA, después de agenda-bot.sql.
--
-- Solo alcanza los turnos próximos que ese mismo número sacó por WhatsApp. Los
-- que cargó el personal no se ven ni se tocan: esos los resuelve recepción.
-- Antes de cancelar o cambiar se guarda una copia en bot_privado.cambios.
-- Para quitarlo:
--   drop function public.bot_mis_turnos(text, text);
--   drop function public.bot_cancelar(text, text, date, text);
--   drop function public.bot_reprogramar(text, text, date, text, date, text);
--   drop table bot_privado.cambios; drop function bot_privado.origen(text);
begin;

create table bot_privado.cambios (
  id bigint generated always as identity primary key,
  cuando timestamptz not null default now(),
  accion text not null check (accion in ('cancelado', 'reprogramado')),
  turno jsonb not null
);

create function bot_privado.origen(p_telefono text) returns text
language plpgsql immutable set search_path = '' as $$
declare v text := regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g');
begin
  if length(v) not between 8 and 15 then
    raise exception 'teléfono no válido' using errcode = '22023';
  end if;
  return 'WhatsApp +' || v;
end $$;

create function public.bot_mis_turnos(p_clave text, p_telefono text)
returns table (fecha date, hora text, tratamiento text, confirmado boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform bot_privado.comprobar(p_clave);
  return query
    select u.fecha, left(u.hora, 5), u.tratamiento, u.confirmado from public.turnos u
    where u.creado_por = bot_privado.origen(p_telefono)
      and u.fecha + make_interval(mins => bot_privado.minutos(u.hora)) > bot_privado.ahora()
    order by 1, 2 limit 5;
end $$;

-- Devuelve 'ok' o 'no_existe'.
create function public.bot_cancelar(p_clave text, p_telefono text, p_fecha date, p_hora text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_turno public.turnos;
begin
  perform bot_privado.comprobar(p_clave);
  delete from public.turnos u
    where u.creado_por = bot_privado.origen(p_telefono) and u.fecha = p_fecha and left(u.hora, 5) = p_hora
      and u.fecha + make_interval(mins => bot_privado.minutos(u.hora)) > bot_privado.ahora()
    returning * into v_turno;
  if v_turno.id is null then return 'no_existe'; end if;
  insert into bot_privado.cambios (accion, turno) values ('cancelado', to_jsonb(v_turno));
  return 'ok';
end $$;

-- Devuelve 'ok', 'ocupado' o 'no_existe'. El turno cambiado vuelve a quedar sin confirmar.
create function public.bot_reprogramar(
  p_clave text, p_telefono text, p_fecha date, p_hora text, p_nueva_fecha date, p_nueva_hora text
) returns text language plpgsql security definer set search_path = '' as $$
declare v_turno public.turnos;
begin
  perform bot_privado.comprobar(p_clave);
  -- El mismo candado que bot_reservar: los pedidos del bot pasan de a uno.
  perform pg_advisory_xact_lock(hashtext('bot_reservar'));
  select * into v_turno from public.turnos u
    where u.creado_por = bot_privado.origen(p_telefono) and u.fecha = p_fecha and left(u.hora, 5) = p_hora
      and u.fecha + make_interval(mins => bot_privado.minutos(u.hora)) > bot_privado.ahora()
    for update;
  if v_turno.id is null then return 'no_existe'; end if;
  if not exists (select 1 from bot_privado.libres(v_turno.tratamiento) l
                 where l.fecha = p_nueva_fecha and l.hora = p_nueva_hora) then
    return 'ocupado';
  end if;
  insert into bot_privado.cambios (accion, turno) values ('reprogramado', to_jsonb(v_turno));
  update public.turnos u set fecha = p_nueva_fecha, hora = p_nueva_hora, confirmado = false where u.id = v_turno.id;
  return 'ok';
exception when unique_violation then
  return 'ocupado';
end $$;

revoke all on all functions in schema bot_privado from public;
revoke all on function public.bot_mis_turnos(text, text) from public, authenticated;
revoke all on function public.bot_cancelar(text, text, date, text) from public, authenticated;
revoke all on function public.bot_reprogramar(text, text, date, text, date, text) from public, authenticated;
grant execute on function public.bot_mis_turnos(text, text) to anon;
grant execute on function public.bot_cancelar(text, text, date, text) to anon;
grant execute on function public.bot_reprogramar(text, text, date, text, date, text) to anon;

commit;
