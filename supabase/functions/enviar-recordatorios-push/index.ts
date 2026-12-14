import { withSupabase } from 'npm:@supabase/server@1';
import webpush from 'npm:web-push@3.6.7';

function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

const vapidPublicKey = requiredEnv('VAPID_PUBLIC_KEY');
const vapidPrivateKey = requiredEnv('VAPID_PRIVATE_KEY');
const vapidSubject = requiredEnv('VAPID_SUBJECT');

webpush.setVapidDetails(vapidSubject, vapidPublicKey, vapidPrivateKey);

export default {
  fetch: withSupabase({ auth: 'secret:mi_jardin_push_api_key' }, async (request, { supabaseAdmin }) => {
    if (request.method !== 'POST') {
      return new Response('Method not allowed', { status: 405, headers: { Allow: 'POST' } });
    }

    const supabase = supabaseAdmin;
    const { data: recordatorios, error: errorRecordatorios } = await supabase
      .from('recordatorios')
      .select('id, usuario_id, titulo, fecha_hora, plantas!recordatorios_planta_fk(nombre)')
      .eq('estado', 'pendiente')
      .is('notificado_en', null)
      .lte('fecha_hora', new Date().toISOString());
    if (errorRecordatorios) {
      console.error('Could not load due reminders:', errorRecordatorios);
      return Response.json({ error: 'Could not load due reminders' }, { status: 500 });
    }

    let notificacionesEnviadas = 0;
    let suscripcionesEliminadas = 0;
    const errores: string[] = [];

    for (const recordatorio of recordatorios || []) {
      const { data: suscripciones, error: errorSuscripciones } = await supabase
        .from('push_subscriptions')
        .select('endpoint, subscription')
        .eq('usuario_id', recordatorio.usuario_id);
      if (errorSuscripciones) {
        errores.push(`Could not load subscriptions for reminder ${recordatorio.id}`);
        console.error('Could not load push subscriptions:', errorSuscripciones);
        continue;
      }
      if (!suscripciones?.length) continue;

      const planta = Array.isArray(recordatorio.plantas)
        ? recordatorio.plantas[0]
        : recordatorio.plantas;
      const payload = JSON.stringify({
        title: recordatorio.titulo || 'Mi Jardín',
        body: planta?.nombre || recordatorio.titulo || '',
        url: '/',
      });
      let algunaEnviada = false;

      for (const suscripcion of suscripciones) {
        try {
          await webpush.sendNotification(suscripcion.subscription, payload, { TTL: 86400 });
          notificacionesEnviadas += 1;
          algunaEnviada = true;
        } catch (error) {
          const statusCode = (error as { statusCode?: number }).statusCode;
          if (statusCode === 404 || statusCode === 410) {
            const { error: errorEliminar } = await supabase
              .from('push_subscriptions')
              .delete()
              .eq('endpoint', suscripcion.endpoint);
            if (errorEliminar) {
              errores.push(`Could not remove expired subscription for reminder ${recordatorio.id}`);
              console.error('Could not remove expired push subscription:', errorEliminar);
            } else {
              suscripcionesEliminadas += 1;
            }
            continue;
          }
          errores.push(`Push delivery failed for reminder ${recordatorio.id}`);
          console.error('Push delivery failed:', error);
        }
      }

      if (algunaEnviada) {
        const { error: errorMarcar } = await supabase
          .from('recordatorios')
          .update({ notificado_en: new Date().toISOString() })
          .eq('id', recordatorio.id)
          .eq('estado', 'pendiente')
          .is('notificado_en', null);
        if (errorMarcar) {
          errores.push(`Could not mark reminder ${recordatorio.id} as notified`);
          console.error('Could not update reminder notification timestamp:', errorMarcar);
        }
      }
    }

    return Response.json({
      processed: recordatorios?.length || 0,
      sent: notificacionesEnviadas,
      removedSubscriptions: suscripcionesEliminadas,
      errors: errores,
    }, { status: errores.length ? 207 : 200 });
  }),
};
