const path = require('path');
const multer = require('multer');
const { AppError } = require('../utils/errors');

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5 MB

const imageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.mimetype)) {
      return cb(new AppError('Only JPG, PNG, WEBP, or GIF images are allowed', 400));
    }
    cb(null, true);
  },
});

const excelUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (!['.xlsx', '.csv', '.xls'].includes(ext)) {
      return cb(new AppError('Only .xlsx or .csv files are allowed', 400));
    }
    cb(null, true);
  },
});

module.exports = { imageUpload, excelUpload };
