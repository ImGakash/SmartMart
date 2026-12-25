const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });

const { connectProducer } = require('../src/events/kafka');
const outboxRelay = require('../src/events/outboxRelay');
const notificationsConsumer = require('../src/events/notificationsConsumer');
const searchIndexerConsumer = require('../src/events/searchIndexerConsumer');

const role = process.argv[2];

async function main() {
  if (role === 'relay') {
    await connectProducer();
    outboxRelay.start();
    console.log('READY:relay');
  } else if (role === 'notifications') {
    await notificationsConsumer.start();
    console.log('READY:notifications');
  } else if (role === 'search-indexer') {
    await searchIndexerConsumer.start();
    console.log('READY:search-indexer');
  } else {
    console.error(`Unknown role: ${role}`);
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(`Worker [${role}] fatal error:`, err);
  process.exit(1);
});
