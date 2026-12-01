# Basil & Brass headcount

Upload an event's guest list (Excel template with `Guests` and `Event` sheets) and get it checked before anyone is emailed.

Live: https://basil-brass-headcount-cyan.vercel.app

Status: file checking only. Emailing, reply reading and the headcount report are not built yet.

    npm install
    npm test
    npm run dev   # http://localhost:4317

`POST /api/upload` with the file in form field `file` returns JSON: `{ ok, event, guests }` or `{ ok: false, errors }`.
