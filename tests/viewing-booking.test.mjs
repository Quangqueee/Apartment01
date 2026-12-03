import assert from 'node:assert/strict';
import test from 'node:test';
import { validateViewingSlots, validViewingDate, validViewingPhone, formatViewingPhone, viewingPreferencesLabel } from '../src/lib/viewing-booking.ts';

const now = new Date('2026-10-31T03:00:00.000Z'); // 10:00 Hanoi

test('viewing request accepts up to three different future proposals', () => {
  assert.equal(validateViewingSlots([
    { date: '2026-10-31', time: '12:00' },
    { date: '2026-11-01', time: '' },
    { date: '2026-11-02', time: '18:30' },
  ], now), null);
  assert.match(validateViewingSlots([{ date: '2026-11-01', time: '' }, { date: '2026-11-01', time: '' }], now), /khác nhau/);
  assert.match(validateViewingSlots(Array.from({ length: 4 }, (_, i) => ({ date: `2026-11-0${i + 1}`, time: '' })), now), /ba/);
});

test('viewing request rejects past, too-soon, invalid and closed-hour appointments', () => {
  assert.match(validateViewingSlots([{ date: '2026-10-30', time: '18:00' }], now), /12 tháng/);
  assert.match(validateViewingSlots([{ date: '2026-10-31', time: '11:59' }], now), /2 giờ/);
  assert.match(validateViewingSlots([{ date: '2026-10-31', time: '' }], now), /hôm nay/);
  assert.match(validateViewingSlots([{ date: '2026-11-01', time: '07:59' }], now), /08:00/);
  assert.match(validateViewingSlots([{ date: '2026-11-01', time: '22:01' }], now), /08:00/);
  assert.match(validateViewingSlots([{ date: '2026-02-30', time: '' }], now), /12 tháng/);
});

test('contact numbers and preference summary', () => {
  assert.equal(validViewingDate('2026-02-30'), false);
  assert.equal(validViewingDate('2028-02-29'), true);
  assert.equal(validViewingPhone('081 2442 111'), true);
  assert.equal(validViewingPhone('+84 81 2442 111'), true);
  assert.equal(validViewingPhone('123'), false);
  assert.equal(validViewingPhone('abc 0812442111'), false);
  assert.equal(formatViewingPhone('0812442111'), '0812 442 111');
  assert.equal(formatViewingPhone('+84 812 442 111'), '+84 812 442 111');
  assert.equal(formatViewingPhone('12345'), '12345');
  assert.match(viewingPreferencesLabel({ mode: 'video', slots: [{ date: '2026-11-01', time: '15:00' }], contactChannel: 'zalo' }), /Video.*01\/11\/2026.*Zalo/);
});
