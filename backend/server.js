
const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const dotenv = require('dotenv');
const cors = require('cors');

dotenv.config();

const app = express();
app.use(cors());
app.use(express.json());

// ------------------- MONGOOSE MODELS -------------------

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true },
  password: { type: String, required: true },
  createdAt: { type: Date, default: Date.now },
});



userSchema.pre('save', async function() {
  if (this.isModified('password')) {
    this.password = await bcrypt.hash(this.password, 10);
  }
});



const User = mongoose.model('User', userSchema);

const applicationSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  company: { type: String, required: true },
  role: { type: String, required: true },
  status: { type: String, enum: ['applied', 'interview', 'offer', 'rejected'], default: 'applied' },
  appliedAt: { type: Date, default: Date.now },
});

const Application = mongoose.model('Application', applicationSchema);

// ------------------- AUTH MIDDLEWARE -------------------

const auth = async (req, res, next) => {
  const token = req.header('Authorization')?.replace('Bearer ', '');
  if (!token) return res.status(401).json({ message: 'No token, authorization denied' });

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded.id;
    next();
  } catch (err) {
    res.status(401).json({ message: 'Token is not valid' });
  }
};

// ------------------- AUTH ROUTES -------------------

// Signup
app.post('/api/auth/signup', async (req, res) => {
  const { name, email, password } = req.body;
  try {
    let user = await User.findOne({ email });
    if (user) return res.status(400).json({ message: 'User already exists' });

    user = new User({ name, email, password });
    await user.save();

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET , { expiresIn: '7d' });
    res.status(201).json({ token, user: { id: user._id, name: user.name, email: user.email } });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Login
app.post('/api/auth/login', async (req, res) => {
  const { email, password } = req.body;
  try {
    const user = await User.findOne({ email });
    if (!user) return res.status(400).json({ message: 'Invalid credentials' });

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return res.status(400).json({ message: 'Invalid credentials' });

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user: { id: user._id, name: user.name, email: user.email } });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// ------------------- APPLICATION ROUTES -------------------

// Get all applications for logged-in user
app.get('/api/applications', auth, async (req, res) => {
  try {
    const applications = await Application.find({ user:req.user});
    res.json(applications);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Get single application
app.get('/api/applications/:id', auth, async (req, res) => {
  try {
    const appData = await Application.findOne({ _id: req.params.id, user: req.user });
    if (!appData) return res.status(404).json({ message: 'Application not found' });
    res.json(appData);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Create application
app.post('/api/applications', auth, async (req, res) => {
  const { company, role, status } = req.body;

  if (!company || !role) {
    return res.status(400).json({ message: 'Company and role are required' });
  }

  if (status && !['applied', 'interview', 'offer', 'rejected'].includes(status)) {
    return res.status(400).json({ message: 'Invalid status value' });
  }

  try {
    const application = new Application({
      user: req.user,
      company,
      role,
      status: status || 'applied'
    });
    await application.save();
    res.status(201).json(application);
  } catch (err) {
    console.error('Error creating application:', err);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
});


// Update application
app.put('/api/applications/:id', auth, async (req, res) => {
  const { company, role, status } = req.body;
  try {
    const updatedApp = await Application.findOneAndUpdate(
      { _id: req.params.id, user: req.user },
      { company, role, status },
      { new: true }
    );
    if (!updatedApp) return res.status(404).json({ message: 'Application not found' });
    res.json(updatedApp);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Delete application
app.delete('/api/applications/:id', auth, async (req, res) => {
  try {
    const appDeleted = await Application.findOneAndDelete({ _id: req.params.id, user: req.user });
    if (!appDeleted) return res.status(404).json({ message: 'Application not found' });
    res.json({ message: 'Application deleted' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Delete all applications
app.delete('/api/applications', auth, async (req, res) => {
  try {
    await Application.deleteMany({ user: req.user });
    res.json({ message: 'All applications cleared' });
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Filter applications
app.get('/api/applications/filter', auth, async (req, res) => {
  const { status, month } = req.query;
  let filter = { user: req.user };
  if (status) filter.status = status;
  if (month) {
    const start = new Date(`${month}-01`);
    const end = new Date(start.getFullYear(), start.getMonth() + 1, 1);
    filter.appliedAt = { $gte: start, $lt: end };
  }
  try {
    const apps = await Application.find(filter);
    res.json(apps);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Sort applications
app.get('/api/applications/sort', auth, async (req, res) => {
  const { by = 'appliedAt' } = req.query;
  try {
    const apps = await Application.find({ user: req.user }).sort({ [by]: 1 });
    res.json(apps);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Search applications
app.get('/api/applications/search', auth, async (req, res) => {
  const { company } = req.query;
  try {
    const apps = await Application.find({
      user: req.user,
      company: { $regex: company, $options: 'i' },
    });
    res.json(apps);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Get applications for a specific user
app.get('/api/applications/user/:id', auth, async (req, res) => {
  try {
    const apps = await Application.find({ user: req.params.id });
    res.json(apps);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Analytics trends: number of applications per month
app.get('/api/analytics/trends', auth, async (req, res) => {
  try {
    const trends = await Application.aggregate([
      { $match: { user: mongoose.Types.ObjectId(req.user) } },
      { $group: { _id: { $month: '$appliedAt' }, count: { $sum: 1 } } },
      { $sort: { '_id': 1 } },
    ]);
    res.json(trends);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// Analytics top companies by application count
app.get('/api/analytics/top-companies', auth, async (req, res) => {
  try {
    const topCompanies = await Application.aggregate([
      { $match: { user: mongoose.Types.ObjectId(req.user) } },
      { $group: { _id: '$company', count: { $sum: 1 } } },
      { $sort: { count: -1 } },
      { $limit: 5 },
    ]);
    res.json(topCompanies);
  } catch (err) {
    res.status(500).json({ message: 'Server error' });
  }
});

// ------------------- CONNECT DB & SERVER -------------------

const PORT = process.env.PORT || 5000;
mongoose
  .connect(process.env.MONGODB_URI)
  .then(() => {
    console.log('MongoDB connected');
    app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
  })
  .catch((err) => console.error(err));
