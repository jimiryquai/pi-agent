const xlsx = require('xlsx');
const fs = require('fs');

const filename = '/home/james/.pi/agent/Strength Card Builder 4.0.xlsm';
const workbook = xlsx.readFile(filename);

const targets = ['Athletes', 'Exercises', 'Set & Reps Schemes'];
const results = {};

targets.forEach(sheet => {
  const ws = workbook.Sheets[sheet];
  // Convert sheet to JSON array
  results[sheet] = xlsx.utils.sheet_to_json(ws);
});

fs.writeFileSync('/home/james/.pi/agent/strength-card-data.json', JSON.stringify(results, null, 2));
console.log('✅ Successfully extracted data to /home/james/.pi/agent/strength-card-data.json');
