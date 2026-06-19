import { supabase } from '../services/db';
import dotenv from 'dotenv';
import path from 'path';

// Load env
dotenv.config({ path: path.join(__dirname, '../../../.env') });
dotenv.config();

async function cleanFailed() {
  console.log('Connecting to Supabase...');
  try {
    // 1. Delete emails with failed summaries
    const { data: deletedEmails, error: emailErr } = await supabase
      .from('emails')
      .delete()
      .or('summary.eq.Error generating email summary.,summary.eq.Error generating thread summary.')
      .select('id, subject');

    if (emailErr) {
      throw emailErr;
    }

    console.log(`Successfully deleted ${deletedEmails?.length || 0} failed email records.`);
    if (deletedEmails && deletedEmails.length > 0) {
      for (const email of deletedEmails) {
        console.log(`- Deleted: "${email.subject}" (ID: ${email.id})`);
      }
    }

    // 2. Clear thread summaries that failed
    const { data: updatedThreads, error: threadErr } = await supabase
      .from('threads')
      .update({ summary: null })
      .or('summary.eq.Error generating thread summary.,summary.eq.Error generating email summary.')
      .select('id, subject');

    if (threadErr) {
      throw threadErr;
    }

    console.log(`Cleared failed summaries on ${updatedThreads?.length || 0} thread records.`);

  } catch (err: any) {
    console.error('Error cleaning failed summaries:', err.message || err);
  }
}

cleanFailed();
