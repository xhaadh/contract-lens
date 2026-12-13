/**
 * A small example API: the doctor directory from the main README. It only
 * uses Node.js, so it needs no installation, and it keeps its data in memory.
 *
 *   node examples/doctors/api.mjs [--port 3000] [--break-contract]
 *
 * With --break-contract, it answers like the backend in the README's story:
 * "id" and "consultationFee" are strings, and "name" is called "doctorName".
 * That breaks the contract in openapi.yaml, so ContractLens should fail.
 * With --port 0, it picks a free port and prints it.
 */
import { createServer } from 'node:http';
import { parseArgs } from 'node:util';

const { values: options } = parseArgs({
  options: {
    port: { type: 'string', default: '3000' },
    'break-contract': { type: 'boolean', default: false },
  },
});

const doctors = [
  { id: 1, name: 'Dr. John', specialization: 'Cardiology', consultationFee: 500 },
  { id: 2, name: 'Dr. Ada', specialization: 'Surgery', consultationFee: 650, email: 'ada@example.com' },
];

/** A doctor as the API sends it. */
function show(doctor) {
  if (!options['break-contract']) {
    return doctor;
  }
  const broken = {
    id: String(doctor.id),
    doctorName: doctor.name,
    specialization: doctor.specialization,
    consultationFee: String(doctor.consultationFee),
  };
  if (doctor.email !== undefined) {
    broken.email = doctor.email;
  }
  return broken;
}

/** Why a request body isn't a valid new doctor, or undefined when it is. */
function problemWith(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return 'The body must be a JSON object.';
  }
  if (typeof body.name !== 'string' || body.name === '') {
    return '"name" must be a non-empty string.';
  }
  if (typeof body.specialization !== 'string') {
    return '"specialization" must be a string.';
  }
  if (typeof body.consultationFee !== 'number' || body.consultationFee < 0) {
    return '"consultationFee" must be a number of at least 0.';
  }
  if (body.email !== undefined && typeof body.email !== 'string') {
    return '"email" must be a string.';
  }
  return undefined;
}

/** Reads a request body as JSON. Returns undefined when it isn't valid JSON. */
async function readJson(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    return undefined;
  }
}

const server = createServer(async (request, response) => {
  const send = (status, body) => {
    response.writeHead(status, { 'content-type': 'application/json' });
    response.end(JSON.stringify(body));
  };

  const url = new URL(request.url ?? '/', 'http://localhost');
  const doctorPath = /^\/api\/doctors\/(\d+)$/.exec(url.pathname);

  if (url.pathname === '/api/doctors' && request.method === 'GET') {
    const specialization = url.searchParams.get('specialization');
    const found = specialization === null ? doctors : doctors.filter((doctor) => doctor.specialization === specialization);
    send(200, found.map(show));
  } else if (url.pathname === '/api/doctors' && request.method === 'POST') {
    const body = await readJson(request);
    const problem = problemWith(body);
    if (problem !== undefined) {
      send(400, { message: problem });
      return;
    }
    const doctor = { id: doctors.length + 1, name: body.name, specialization: body.specialization, consultationFee: body.consultationFee };
    if (body.email !== undefined) {
      doctor.email = body.email;
    }
    doctors.push(doctor);
    send(201, show(doctor));
  } else if (doctorPath !== null && request.method === 'GET') {
    const id = Number(doctorPath[1]);
    const doctor = doctors.find((candidate) => candidate.id === id);
    if (doctor === undefined) {
      send(404, { message: `No doctor has the ID ${id}.` });
    } else {
      send(200, show(doctor));
    }
  } else if (url.pathname === '/api/doctors' || doctorPath !== null) {
    send(405, { message: `${request.method} isn't supported here.` });
  } else {
    send(404, { message: `Nothing is at ${url.pathname}.` });
  }
});

server.listen(Number(options.port), () => {
  const { port } = server.address();
  const state = options['break-contract'] ? ', breaking its contract on purpose' : '';
  console.log(`The example API is running at http://localhost:${port}/api${state}.`);
});
