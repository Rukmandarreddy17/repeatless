import { supabase } from '../services/db';
import dotenv from 'dotenv';
import path from 'path';

// Load env
dotenv.config({ path: path.join(__dirname, '../../../.env') });
dotenv.config();

async function resetSyncTime() {
  console.log('Resetting last_sync_time for all profiles...');
  try {
    const { data, error } = await supabase
      .from('profiles')
      .update({ last_sync_time: null })
      .neq('id', '00000000-0000-0000-0000-000000000000')
      .select('id, email');

    if (error) {
      throw error;
    }

    console.log(`Successfully reset sync times for ${data?.length || 0} user profile(s).`);
    if (data) {
      for (const p of data) {
        console.log(`- Profile: ${p.email} (ID: ${p.id})`);
      }
    }
  } catch (err: any) {
    console.error('Error resetting sync time:', err.message || err);
  }
}

resetSyncTime();
