const xlsx = require('xlsx');
const path = require('path');

const filename = '/home/james/.pi/agent/Strength Card Builder 4.0.xlsm';
const workbook = xlsx.readFile(filename);
console.log('Available Sheets:', workbook.SheetNames);
