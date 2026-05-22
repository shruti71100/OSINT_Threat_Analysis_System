const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');


dotenv.config();

const app = express();


app.use(cors());
app.use(express.json());


app.get('/', (req, res) => {
  res.json({ 
    message: ' FREE OSINT System Running!',
    status: 'active',
    aiProvider: 'Hugging Face (100% Free)',
    cost: '$0.00'
  });
});


const incidentRoutes = require('./routes/incidents');
app.use('/api/incidents', incidentRoutes);


const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`
  Server is running on port ${PORT}
  `);
});