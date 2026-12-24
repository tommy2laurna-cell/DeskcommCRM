const net = require('node:net');
const denied = () => { throw Error('Red deshabilitada en el ensayo'); };
net.Socket.prototype.connect = denied;
globalThis.fetch = denied;
