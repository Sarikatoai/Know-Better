import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const supabase = createClient(supabaseUrl, supabaseKey)

Deno.serve(async (req) => {
  try {
    const authHeader = req.headers.get('Authorization')
    if (!authHeader) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })
    }

    const token = authHeader.replace('Bearer ', '')
    const { data: { user }, error: authError } = await supabase.auth.getUser(token)
    if (authError || !user) {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), { status: 401 })
    }

    const userId = user.id

    const { data: dogs } = await supabase
      .from('dogs')
      .select('dog_id')
      .eq('owner_id', userId)
    const dogIds = (dogs ?? []).map((d: any) => d.dog_id)

    // vet_updates has NO ACTION FKs on dog_id and alert_id — delete before cascade
    if (dogIds.length > 0) {
      await supabase.from('vet_updates').delete().in('dog_id', dogIds)
    }

    // scheduled_notifications has no FK — won't cascade
    await supabase.from('scheduled_notifications').delete().eq('user_id', userId)

    // Delete dog profile photos from storage
    if (dogIds.length > 0) {
      const photoFiles = dogIds.flatMap((id: string) => [`${id}.jpg`, `${id}.png`])
      await supabase.storage.from('dog-profiles').remove(photoFiles)
    }

    // Deleting users cascades: dogs → alerts, baselines, check_ins → responses/signals,
    // health_events, vet_reports, family_members, analytics_events
    const { error: deleteUserError } = await supabase
      .from('users')
      .delete()
      .eq('user_id', userId)
    if (deleteUserError) throw deleteUserError

    const { error: deleteAuthError } = await supabase.auth.admin.deleteUser(userId)
    if (deleteAuthError) throw deleteAuthError

    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  } catch (error) {
    return new Response(JSON.stringify({ error: (error as Error).message }), { status: 500 })
  }
})
