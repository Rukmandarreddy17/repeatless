import { GmailService } from '../services/gmail';
import { supabase } from '../services/db';
import dotenv from 'dotenv';
import path from 'path';

// Load env
dotenv.config({ path: path.join(__dirname, '../../../.env') });
dotenv.config();

const userId = '8bc3ebeb-4c40-4006-8986-c13b204c0c3d'; // Rukmandar Reddy
const targetMessageId = '19edeb700bf4f4b6';

async function diagnose() {
  console.log(`Diagnosing message ${targetMessageId} for user ${userId}...`);
  try {
    const gmail = await GmailService.getFreshClient(userId);
    const msg = await gmail.users.messages.get({
      userId: 'me',
      id: targetMessageId,
      format: 'full'
    });

    const payload = msg.data.payload;
    console.log('\n--- ROOT PAYLOAD INFO ---');
    console.log(`MimeType: ${payload.mimeType}`);
    console.log(`Has Body Data: ${!!payload.body?.data}`);
    console.log(`Has Parts: ${!!payload.parts}`);
    if (payload.parts) {
      console.log(`Parts Count: ${payload.parts.length}`);
      payload.parts.forEach((p: any, i: number) => {
        console.log(`  Part [${i}]: mimeType=${p.mimeType}, hasData=${!!p.body?.data}, hasParts=${!!p.parts}`);
        if (p.parts) {
          p.parts.forEach((sp: any, j: number) => {
            console.log(`    Sub-part [${i}.${j}]: mimeType=${sp.mimeType}, hasData=${!!sp.body?.data}`);
          });
        }
      });
    }

    // Call the static parseEmailBody method
    const parsedText = (GmailService as any).parseEmailBody(payload);
    console.log('\n--- PARSED TEXT RESULT (first 300 chars) ---');
    console.log(parsedText.substring(0, 300));
    console.log('\nDoes it contain HTML tags? ', parsedText.includes('<html') || parsedText.includes('<body'));

  } catch (err: any) {
    console.error('Diagnosis failed:', err.message || err);
  }
}

diagnose();
