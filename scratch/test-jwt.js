import jwt from 'jsonwebtoken';

const JWT_SECRET = 'smartassess_super_secret_2024';
const payload = { id: 7, name: 'Siddhi Patil', email: 'patilsiddhi885@gmil.com', role: 'faculty' };
const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '8h' });

const parts = token.split('.');
console.log('Payload part:', parts[1]);
console.log('Payload part length:', parts[1].length);
console.log('Is multiple of 4?', parts[1].length % 4 === 0);

try {
  const decoded = atob(parts[1]);
  console.log('Decoded successfully using atob:', decoded);
} catch (err) {
  console.error('atob failed:', err.message);
}
