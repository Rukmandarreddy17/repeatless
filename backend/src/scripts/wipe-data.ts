import { supabase } from '../services/db';
import dotenv from 'dotenv';
import path from 'path';

// Load env
dotenv.config({ path: path.join(__dirname, '../../../.env') });
dotenv.config();

async function wipeData() {
  console.log('Wiping all threads and emails for a fresh sync...');
  try {
    const { error: emailErr } = await supabase.from('emails').delete().neq('id', 'dummy');
    if (emailErr) throw emailErr;
    console.log('Successfully wiped emails table.');

    const { error: threadErr } = await supabase.from('threads').delete().neq('id', 'dummy');
    if (threadErr) throw threadErr;
    console.log('Successfully wiped threads table.');

    const { data: profileData, error: profileErr } = await supabase
      .from('profiles')
      .update({ last_sync_time: null })
      .neq('id', '00000000-0000-0000-0000-000000000000')
      .select('id, email');

    if (profileErr) throw profileErr;
    console.log(`Successfully reset last_sync_time for ${profileData?.length || 0} user profile(s).`);

  } catch (err: any) {
    console.error('Wipe error:', err.message || err);
  }
}

wipeData();
