/**
 * A small example API for the CI/CD examples: the doctor directory from the
 * README. It only uses Node.js, so it needs no installation.
 *
 *   node examples/ci/doctors-api.mjs [--port 3000] [--break-contract]
 *
 * With --break-contract, it answers like the backend in the README's example:
 * "id" and "consultationFee" are strings, and "name" is called "doctorName".
 * That breaks the contract in openapi.yaml, so ContractLens should fail.
 */
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';

const { values: options } = parseArgs({
  options: {
    port: { type: 'string', default: '3000' },
    'break-contract': { type: 'boolean', default: false },
  },
});

const DOCTORS = [
  { id: 1, name: 'Dr. John', specialization: 'Cardiology', consultationFee: 500 },
  { id: 2, name: 'Dr. Ada', specialization: 'Surgery', consultationFee: 650 },
];

/** A doctor as the API sends it. */
function show(doctor) {
  if (!options['break-contract']) {
    return doctor;
  }
  return {
    id: String(doctor.id),
    doctorName: doctor.name,
    specialization: doctor.specialization,
    consultationFee: String(doctor.consultationFee),
  };
}

const server = createServer((request, response) => {
  const send = (status, body) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  };

  const { pathname } = new URL(request.url ?? '/', 'http://localhost');
  if (request.method !== 'GET') {
    send(405, { message: 'This example API only answers GET requests.' });
  } else if (pathname === '/api/doctors') {
    send(200, DOCTORS.map(show));
  } else if (/^\/api\/doctors\/\d+$/.test(pathname)) {
    const id = Number(pathname.split('/').at(-1));
    const doctor = DOCTORS.find((candidate) => candidate.id === id);
    send(doctor === undefined ? 404 : 200, doctor === undefined ? { message: `No doctor has the ID ${id}.` } : show(doctor));
  } else {
    send(404, { message: `Nothing is at ${pathname}.` });
  }
});

server.listen(Number(options.port), () => {
  const state = options['break-contract'] ? ', breaking its contract on purpose' : '';
  console.log(`The example API is running at http://localhost:${options.port}/api${state}.`);
});
