const express = require('express');
const app = express();

const server = app.listen(3003, () => {
    console.log('Test server started');
});

setTimeout(() => {
    console.log('Listening:', server.listening);
    console.log('Address:', server.address());
    console.log('Active handles:', process._getActiveHandles().map(h => h.constructor.name));
}, 1000);
