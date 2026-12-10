import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { readEncryptedJsonFile } from './utils/cryptoVault.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const usersPath = path.join(__dirname, 'users.json');
const csvPath = path.join(__dirname, '..', 'invoices', 'users', 'users_credentials.csv');

export function exportCredentials() {
  if (process.env.NODE_ENV === 'production') return;
  if (!fs.existsSync(usersPath)) {
    console.log('No users.json file found. No credentials to export.');
    return;
  }

  try {
    const users = readEncryptedJsonFile(usersPath, {});
    const usernames = Object.keys(users);

    if (usernames.length === 0) {
      console.log('No users found in the system. Empty CSV created.');
      fs.mkdirSync(path.dirname(csvPath), { recursive: true });
      fs.writeFileSync(csvPath, 'Username,PasswordProtection,TwoFactorEnabled\n', 'utf8');
      return;
    }

    let csvContent = 'Username,PasswordProtection,TwoFactorEnabled\n';
    for (const username of usernames) {
      const twoFa = users[username].twoFactorEnabled ? 'ENABLED' : 'DISABLED';
      csvContent += `${username},[HASHED_SCRYPT],${twoFa}\n`;
    }

    fs.mkdirSync(path.dirname(csvPath), { recursive: true });
    fs.writeFileSync(csvPath, csvContent, 'utf8');
    console.log(`Successfully exported ${usernames.length} users to ${csvPath}`);
  } catch (err) {
    console.error('Failed to export credentials:', err);
  }
}
