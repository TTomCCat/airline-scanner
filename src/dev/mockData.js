// Sample tickets for local development only (main.jsx imports this under import.meta.env.DEV,
// so it is left out of the production build).
//   http://localhost:5173/?mock        add the sample tickets
//   http://localhost:5173/?mock=clear  remove them (your own tickets are not touched)
import { deleteTickets, listTickets, restoreTickets } from '../lib/db.js';

const CITY = { SGN: 'Ho Chi Minh City', HAN: 'Hanoi', DAD: 'Da Nang', KUL: 'Kuala Lumpur' };
const PREFIX = 'mock-';

/** `days` from today, local time, as YYYY-MM-DD. */
function day(days) {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString('sv-SE');
}

// [flight, days from today, from, to, [[name, seat, note]]]
const FLIGHTS = [
  ['VN 0213', 0, 'SGN', 'HAN', [
    ['NGUYEN/VAN AN', '12A', ''],
    ['TRAN/THI BICH', '12A', ''], // same seat: shows the duplicate warning
    ['LE/MINH CHAU', '14C', 'Wheelchair'],
    ['PHAM/QUOC DUNG', '3F', 'Excess baggage 5 kg'],
    ['VO/THI NGOC HUONG GIANG', '21B', ''], // long name
  ]],
  ['VN 0124', 2, 'SGN', 'DAD', [
    ['HOANG/GIA HUY', '7D', ''],
    ['DANG/THU HA', '7E', ''],
  ]],
  ['MH 0759', -16, 'SGN', 'KUL', [['DOE/JOHN', '26D', '']]],
];

function mockTickets() {
  let n = 0;
  return FLIGHTS.flatMap(([flight, days, from, to, people]) =>
    people.map(([name, seat, note]) => {
      n += 1;
      const savedAt = Date.now() - n * 4 * 60_000;
      const [lastName, firstName] = name.split('/');
      return {
        id: PREFIX + n,
        name, lastName, firstName, seat, note, flight, from, to,
        fromCity: CITY[from],
        toCity: CITY[to],
        flightDate: day(days),
        pnr: `MOCK${String(n).padStart(2, '0')}`,
        cabin: 'Y',
        cabinName: 'Economy',
        sequence: String(n).padStart(4, '0'),
        raw: `MOCK ${name} ${flight} ${seat}`,
        savedAt,
        createdAt: savedAt,
        updatedAt: savedAt,
      };
    }),
  );
}

export async function runMockFromUrl() {
  const url = new URL(location.href);
  const mode = url.searchParams.get('mock');
  if (mode === null) return;
  if (mode === 'clear') await deleteTickets((await listTickets()).map((tk) => tk.id).filter((id) => id.startsWith(PREFIX)));
  else await restoreTickets(mockTickets()); // fixed ids: running it again replaces, never piles up
  url.searchParams.delete('mock'); // a reload must not undo your edits to the samples
  history.replaceState(null, '', url);
}
