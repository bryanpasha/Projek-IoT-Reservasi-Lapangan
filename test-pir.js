const mqtt = require('mqtt');
const c = mqtt.connect('mqtt://broker.hivemq.com:1883');
c.on('connect', () => {
  const msg = JSON.stringify({
    deviceId: 'test-script',
    id_lapangan: 2,
    motion_detected: true,
    timestamp: new Date().toISOString()
  });
  c.publish('kelompok42/futsal/iot/pir/motion', msg, { qos: 1 }, () => {
    console.log('Pesan terkirim ke broker');
    c.end();
  });
});
c.on('error', (e) => console.log('Error:', e.message));