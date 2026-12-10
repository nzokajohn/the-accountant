import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { parseKsefXml } from './ksef.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const dataDir = path.join(__dirname, 'data');
const users = fs.readdirSync(dataDir).filter(f => fs.statSync(path.join(dataDir, f)).isDirectory());

for (const username of users) {
  const salesXmlDir = path.join(dataDir, username, 'invoices', 'sales', 'ksef_xmls');
  const expensesXmlDir = path.join(dataDir, username, 'invoices', 'expenses', 'ksef_xmls');
  const parsedDataPath = path.join(__dirname, `parsed_data_${username}.json`);

  const results = [];

  const parseDir = (dir, subjectType) => {
    if (!fs.existsSync(dir)) return;
    const files = fs.readdirSync(dir).filter(f => f.endsWith('.xml'));
    for (const file of files) {
      const ksefRef = file
        .replace(/^ksef_/, '')
        .replace('.xml', '')
        .replace(/_/g, '-');
      
      const xmlPath = path.join(dir, file);
      const xmlStr = fs.readFileSync(xmlPath, 'utf8');
      const record = parseKsefXml(xmlStr, ksefRef, subjectType);
      if (record) {
        delete record.rawXml;
        results.push(record);
      }
    }
  };

  parseDir(salesXmlDir, 'Subject1');
  parseDir(expensesXmlDir, 'Subject2');

  if (results.length > 0) {
    if (fs.existsSync(parsedDataPath)) {
      try {
        const existing = JSON.parse(fs.readFileSync(parsedDataPath, 'utf8'));
        existing.forEach(doc => {
          if (!doc.ksef_ref && !doc.filename?.endsWith('.xml')) {
            const dup = results.find(r => r.invoice_num === doc.invoice_num && r.category === doc.category);
            if (!dup) results.push(doc);
          }
        });
      } catch (e) {}
    }
    fs.writeFileSync(parsedDataPath, JSON.stringify(results, null, 2), 'utf8');
    console.log(`[Sync] ${username}: parsed and saved ${results.length} documents to ${parsedDataPath}`);
  }
}
