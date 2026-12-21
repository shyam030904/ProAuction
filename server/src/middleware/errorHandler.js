const { ZodError } = require('zod');

function notFound(_req, res) {
  res.status(404).json({ message: 'API route not found' });
}

function errorHandler(err, _req, res, _next) {
  if (err instanceof ZodError) {
    return res.status(400).json({
      message: 'Validation failed',
      errors: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }

  // Postgres unique violation
  if (err && err.code === '23505') {
    return res.status(409).json({
      message: err.details || err.message || 'Duplicate value for unique field',
    });
  }

  // Postgres invalid UUID / input syntax
  if (err && err.code === '22P02') {
    return res.status(400).json({ message: 'Invalid ID format' });
  }

  // Multer file size / filter errors
  if (err && err.name === 'MulterError') {
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ message: 'File is too large. Maximum allowed size is 5 MB.' });
    }
    return res.status(400).json({ message: err.message });
  }

  const statusCode = err.statusCode || 500;
  if (statusCode >= 500) {
    console.error('[Server Error]', err);
  }
  res.status(statusCode).json({
    message: err.message || 'Internal server error',
    ...(err.details ? { details: err.details } : {}),
  });
}

module.exports = { notFound, errorHandler };
