import { supabase } from '../services/db';
import dotenv from 'dotenv';
import path from 'path';

// Load env
dotenv.config({ path: path.join(__dirname, '../../../.env') });
dotenv.config();

async function checkEmail() {
  console.log('Fetching last 3 emails from database...');
  try {
    const { data: emails, error } = await supabase
      .from('emails')
      .select('id, subject, snippet, body')
      .order('date', { ascending: false })
      .limit(3);

    if (error) throw error;

    if (!emails || emails.length === 0) {
      console.log('No emails found in database. Did you trigger the Sync Inbox after the database wipe?');
      return;
    }

    for (const email of emails) {
      console.log('\n======================================');
      console.log(`Subject: "${email.subject}" (ID: ${email.id})`);
      console.log(`Snippet: "${email.snippet}"`);
      console.log('Body Preview (first 500 chars):');
      console.log(email.body ? email.body.substring(0, 500) : 'NULL');
    }
  } catch (err: any) {
    console.error('Error checking emails:', err.message || err);
  }
}

checkEmail();
