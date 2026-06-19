import { supabase } from '../services/db';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.join(__dirname, '../../../.env') });
dotenv.config();

async function main() {
  try {
    const { data: emails, error } = await supabase
      .from('emails')
      .select('id, subject, category, summary, date')
      .order('date', { ascending: false });

    if (error) throw error;

    console.log(`Total emails in database: ${emails?.length || 0}`);
    if (emails) {
      emails.forEach((e, idx) => {
        console.log(`\nEmail #${idx + 1}:`);
        console.log(`- ID: ${e.id}`);
        console.log(`- Date: ${e.date}`);
        console.log(`- Subject: "${e.subject}"`);
        console.log(`- Category: ${e.category}`);
        console.log(`- Summary: ${e.summary ? `"${e.summary}"` : 'NULL / MISSING'}`);
      });
    }
  } catch (err: any) {
    console.error('Error fetching emails:', err.message || err);
  }
}

main();
