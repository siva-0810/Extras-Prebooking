import 'dotenv/config'; import express from 'express'; import cors from 'cors'; import mongoose from 'mongoose'; import bcrypt from 'bcryptjs'; import jwt from 'jsonwebtoken'; import rateLimit from 'express-rate-limit'; import ExcelJS from 'exceljs'; import nodemailer from 'nodemailer';
const app = express(); app.use(cors({ origin: (process.env.CLIENT_URL || 'http://localhost:5173').split(',') })); app.use(express.json());app.get("/", (req, res) => {
  res.send("Student Dinner Portal API is running!");
}); app.use('/api/auth/login', rateLimit({ windowMs: 900000, limit: 10 }));
const Admin = mongoose.model('Admin', new mongoose.Schema({ name: String, email: { type: String, unique: true }, passwordHash: String }));
const Extra = new mongoose.Schema({ name: { type: String, required: true }, category: { type: String, enum: ['Veg', 'Non-Veg'] }, enabled: { type: Boolean, default: true } });
const Menu = mongoose.model('Menu', new mongoose.Schema({ dinnerItems: [{ name: String }], extras: [Extra], published: Boolean, publishedAt: Date, closesAt: Date, durationHours: { type: Number, default: 8 }, manuallyClosed: { type: Boolean, default: false }, reportSentAt: Date }, { timestamps: true }));

const bookingSchema = new mongoose.Schema({
  studentName: { type: String, required: true },
  normalizedStudentName: { type: String },
  batch: {
    type: String,
    enum: ['2022', '2023', '2024', '2025', '2026']
  },
  extras: [{
    name: String,
    category: String,
    quantity: Number
  }],
  menuId: mongoose.Schema.Types.ObjectId,
  bookingWindowId: { type: Date }
}, { timestamps: true });

bookingSchema.index(
  { normalizedStudentName: 1, batch: 1, bookingWindowId: 1 },
  {
    unique: true,
    partialFilterExpression: {
      normalizedStudentName: { $type: 'string' },
      bookingWindowId: { $type: 'date' }
    }
  }
);

const Booking = mongoose.model('Booking', bookingSchema);

const auth = (req, res, next) => { try { const t = (req.headers.authorization || '').replace('Bearer ', ''); req.admin = jwt.verify(t, process.env.JWT_SECRET); next() } catch { return res.status(401).json({ message: 'Admin login required' }) } };
const current = async () => await Menu.findOne().sort({ createdAt: -1 }) || await Menu.create({ dinnerItems: [], extras: [], published: false });
app.get('/api/health', (q, s) => s.json({ status: 'ok' }));
app.post('/api/auth/login', async (q, s) => { const a = await Admin.findOne({ email: String(q.body.email || '').toLowerCase() }); if (!a || !await bcrypt.compare(q.body.password || '', a.passwordHash)) return s.status(401).json({ message: 'Invalid email or password' }); s.json({ token: jwt.sign({ id: a._id, name: a.name, email: a.email }, process.env.JWT_SECRET, { expiresIn: '1d' }), admin: { name: a.name, email: a.email } }) });
app.get('/api/auth/me', auth, (q, s) => s.json({ admin: q.admin }));
app.get('/api/public/menu', async (q, s) => { const m = await Menu.findOne().sort({ createdAt: -1 }); const open = !!(m?.published && !m.manuallyClosed && m.closesAt > Date.now()); s.json({ menu: open ? m : null, bookingOpen: open }) });

app.post('/api/public/bookings', async (q, s) => {
  try {
    const m = await Menu.findOne().sort({ createdAt: -1 });

    if (
      !m?.published ||
      m.manuallyClosed ||
      !m.closesAt ||
      m.closesAt <= Date.now()
    ) {
      return s.status(400).json({ message: 'Booking is closed' });
    }

    const { studentName, batch, extras = [] } = q.body;

    if (
      typeof studentName !== 'string' ||
      !studentName.trim() ||
      !['2022', '2023', '2024', '2025', '2026'].includes(String(batch))
    ) {
      return s.status(400).json({ message: 'Enter name and valid batch' });
    }

    if (!m.publishedAt) {
      return s.status(400).json({ message: 'Invalid booking window' });
    }

    const cleanName = studentName.trim();
    const normalizedName = cleanName.toLowerCase();

    const existing = await Booking.findOne({
      normalizedStudentName: normalizedName,
      batch: String(batch),
      bookingWindowId: m.publishedAt
    });

    if (existing) {
      return s.status(409).json({
        message: 'You have already submitted a booking for this window.'
      });
    }

    const allowed = new Map(
      m.extras.filter(x => x.enabled).map(x => [String(x._id), x])
    );

    const chosen = [];

    for (const x of extras) {
      const item = allowed.get(String(x.extraId));
      const n = Number(x.quantity);

      if (!item || !Number.isInteger(n) || n < 1 || n > 20) {
        return s.status(400).json({ message: 'Invalid extra or quantity' });
      }

      chosen.push({
        name: item.name,
        category: item.category,
        quantity: n
      });
    }

    const b = await Booking.create({
      studentName: cleanName,
      normalizedStudentName: normalizedName,
      batch: String(batch),
      extras: chosen,
      menuId: m._id,
      bookingWindowId: m.publishedAt
    });

    return s.status(201).json({
      message: 'Booking submitted',
      bookingId: b._id
    });

  } catch (error) {
    if (error.code === 11000) {
      return s.status(409).json({
        message: 'You have already submitted a booking for this window.'
      });
    }

    console.error(error);
    return s.status(500).json({ message: 'Booking failed. Please try again.' });
  }
});

app.use('/api/admin', auth);
app.get('/api/admin/menu', async (q, s) => s.json({ menu: await current() }));
app.post('/api/admin/dinner', async (q, s) => { const m = await current(); const name = String(q.body.name || '').trim(); if (!name) return s.status(400).json({ message: 'Item name required' }); m.dinnerItems.push({ name }); m.published = false; await m.save(); s.json({ menu: m }) });
app.put('/api/admin/dinner/:id', async (q, s) => { const m = await current(), x = m.dinnerItems.id(q.params.id); if (!x) return s.sendStatus(404); x.name = String(q.body.name || '').trim(); m.published = false; await m.save(); s.json({ menu: m }) });
app.delete('/api/admin/dinner/:id', async (q, s) => { const m = await current(); m.dinnerItems.pull(q.params.id); m.published = false; await m.save(); s.json({ menu: m }) });
app.post('/api/admin/extras', async (q, s) => { const m = await current(), { name, category } = q.body; if (!String(name || '').trim() || !['Veg', 'Non-Veg'].includes(category)) return s.status(400).json({ message: 'Valid name/category required' }); m.extras.push({ name: String(name).trim(), category, enabled: true }); m.published = false; await m.save(); s.json({ menu: m }) });
app.put('/api/admin/extras/:id', async (q, s) => { const m = await current(), x = m.extras.id(q.params.id); if (!x) return s.sendStatus(404); if (q.body.name !== undefined) x.name = String(q.body.name).trim(); if (['Veg', 'Non-Veg'].includes(q.body.category)) x.category = q.body.category; if (q.body.enabled !== undefined) x.enabled = !!q.body.enabled; m.published = false; await m.save(); s.json({ menu: m }) });
app.delete('/api/admin/extras/:id', async (q, s) => { const m = await current(); m.extras.pull(q.params.id); m.published = false; await m.save(); s.json({ menu: m }) });
app.post('/api/admin/publish', async (q, s) => { const m = await current(), h = Number(q.body.durationHours || 8); if (![6, 8, 10, 12].includes(h)) return s.status(400).json({ message: 'Choose 6, 8, 10 or 12 hours' }); if (!m.dinnerItems.length && !m.extras.some(x => x.enabled)) return s.status(400).json({ message: 'Add a dinner item or enabled extra first' }); m.durationHours = h; m.publishedAt = new Date(); m.closesAt = new Date(Date.now() + h * 3600000); m.published = true; m.manuallyClosed = false; m.reportSentAt = null; await m.save(); s.json({ menu: m }) });
app.post('/api/admin/close', async (q, s) => { const m = await current(); m.published = false; m.manuallyClosed = true; await m.save(); s.json({ menu: m }) });


app.delete('/api/admin/bookings/:id', async (q, s) => {
  try {
    const m = await current();

    const booking = await Booking.findOne({
      _id: q.params.id,
      menuId: m._id
    });

    if (!booking) {
      return s.status(404).json({
        message: 'Booking not found'
      });
    }

    await Booking.deleteOne({ _id: booking._id });

    return s.json({
      message: 'Booking deleted successfully'
    });
  } catch (error) {
    console.error(error);
    return s.status(500).json({
      message: 'Failed to delete booking'
    });
  }
});
app.get('/api/admin/bookings', async (q, s) => {
  try {
    const m = await current();

    const bookings = await Booking.find({
      menuId: m._id
    }).sort({ createdAt: -1 }).lean();

    const totals = {};

    bookings.forEach(b => {
      b.extras.forEach(x => {
        const key = `${x.name} (${x.category})`;
        totals[key] = (totals[key] || 0) + x.quantity;
      });
    });

    s.json({
      bookings,
      totals,
      totalBookings: bookings.length
    });

  } catch (error) {
    console.error(error);
    s.status(500).json({ message: 'Failed to load bookings' });
  }
});

app.get('/api/admin/report.xlsx', async (q, s) => { const m = await current(), bs = await Booking.find({ menuId: m._id }).lean(), w = new ExcelJS.Workbook(), sh = w.addWorksheet('Bookings'); sh.columns = [{ header: 'Student', key: 'student', width: 24 }, { header: 'Batch', key: 'batch', width: 12 }, { header: 'Extras', key: 'extras', width: 50 }, { header: 'Booked at', key: 'date', width: 24 }]; bs.forEach(b => sh.addRow({ student: b.studentName, batch: b.batch, extras: b.extras.map(x => `${x.name} (${x.category}) x ${x.quantity}`).join(', '), date: new Date(b.createdAt).toLocaleString() })); sh.getRow(1).font = { bold: true }; const buf = await w.xlsx.writeBuffer(); s.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'); s.setHeader('Content-Disposition', 'attachment; filename="student-dinner-report.xlsx"'); s.send(Buffer.from(buf)) });
async function emailReport(m) { if (m.reportSentAt || !process.env.SMTP_USER || !process.env.SMTP_PASS || !process.env.REPORT_EMAIL) return; const bs = await Booking.find({ menuId: m._id }).lean(), w = new ExcelJS.Workbook(), sh = w.addWorksheet('Bookings'); sh.columns = [{ header: 'Student', key: 'student', width: 24 }, { header: 'Batch', key: 'batch', width: 12 }, { header: 'Extras', key: 'extras', width: 50 }]; bs.forEach(b => sh.addRow({ student: b.studentName, batch: b.batch, extras: b.extras.map(x => `${x.name} x ${x.quantity}`).join(', ') })); const buf = await w.xlsx.writeBuffer(), trans = nodemailer.createTransport({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port: Number(process.env.SMTP_PORT || 465), secure: String(process.env.SMTP_SECURE || 'true') === 'true', auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } }); await trans.sendMail({ from: process.env.SMTP_USER, to: process.env.REPORT_EMAIL, subject: 'Student Dinner Portal - booking closed', text: `Booking closed. Total bookings: ${bs.length}.`, attachments: [{ filename: 'student-dinner-report.xlsx', content: Buffer.from(buf) }] }); m.reportSentAt = new Date(); await m.save() }

setInterval(async () => {
  try {
    const due = await Menu.find({
      published: true,
      manuallyClosed: false,
      closesAt: { $lte: new Date() },
      reportSentAt: null
    });

    for (const m of due) {
      try {
        await emailReport(m);

        m.published = false;
        await m.save();

        console.log('Booking closed and report processed:', m._id);
      } catch (error) {
        console.error('Report failed. Will retry:', error.message);
      }
    }
  } catch (error) {
    console.error('Deadline checker error:', error.message);
  }
}, 60000);

await mongoose.connect(process.env.MONGODB_URI);const PORT = process.env.PORT || 10000;

app.listen(PORT, "0.0.0.0", () => {
  console.log(`API listening on port ${PORT}`);
});