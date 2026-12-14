-- Antes de ejecutar:
-- 1. Habilita Vault, pg_cron y pg_net en Supabase.
-- 2. En Vault guarda:
--    - mi_jardin_supabase_url: https://<project-ref>.supabase.co
--    - mi_jardin_push_api_key: valor de la Secret key llamada "mi_jardin_push_api_key"
-- No guardes las claves directamente en este archivo.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

-- Permite volver a ejecutar este archivo sin crear trabajos duplicados.
select cron.unschedule(jobid)
from cron.job
where jobname = 'mi-jardin-recordatorios-push';

select cron.schedule(
  'mi-jardin-recordatorios-push',
  '* * * * *',
  $job$
    select net.http_post(
      url := (
        select decrypted_secret
        from vault.decrypted_secrets
        where name = 'mi_jardin_supabase_url'
      ) || '/functions/v1/enviar-recordatorios-push',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (
          select decrypted_secret
          from vault.decrypted_secrets
          where name = 'mi_jardin_push_api_key'
        )
      ),
      body := '{}'::jsonb,
      timeout_milliseconds := 10000
    );
  $job$
);
