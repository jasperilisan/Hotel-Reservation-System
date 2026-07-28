const express = require('express');
const { body, param, query } = require('express-validator');
const { handleValidation } = require('../middleware/validate');
const { requireAuth } = require('../middleware/auth');
const ctrl = require('../controllers/reservations.controller');

const router = express.Router();

// Validate as ISO-8601 but keep the value as a plain string — better-sqlite3
// can only bind strings/numbers/buffers/null, not JS Date objects.
const isoDate = (field) =>
  body(field).isISO8601().withMessage(`${field} must be a valid date (YYYY-MM-DD).`);

router.use(requireAuth); // every reservation route requires a logged-in user

router.get(
  '/',
  [
    query('status')
      .optional()
      .isIn(['confirmed', 'checked_in', 'checked_out', 'cancelled']),
    query('user_id').optional().isInt({ min: 1 }),
  ],
  handleValidation,
  ctrl.listReservations
);

router.get(
  '/:id',
  [param('id').isInt({ min: 1 }).withMessage('Invalid reservation id.')],
  handleValidation,
  ctrl.getReservation
);

router.post(
  '/',
  [
    body('room_id').isInt({ min: 1 }).withMessage('A valid room_id is required.'),
    isoDate('check_in'),
    isoDate('check_out'),
    body('guests').optional().isInt({ min: 1 }).withMessage('Guests must be at least 1.'),
    body('notes').optional().trim().isLength({ max: 500 }),
  ],
  handleValidation,
  ctrl.createReservation
);

router.put(
  '/:id',
  [
    param('id').isInt({ min: 1 }).withMessage('Invalid reservation id.'),
    body('check_in').optional().isISO8601(),
    body('check_out').optional().isISO8601(),
    body('guests').optional().isInt({ min: 1 }),
    body('status').optional().isIn(['confirmed', 'checked_in', 'checked_out', 'cancelled']),
    body('notes').optional().trim().isLength({ max: 500 }),
  ],
  handleValidation,
  ctrl.updateReservation
);

router.delete(
  '/:id',
  [param('id').isInt({ min: 1 }).withMessage('Invalid reservation id.')],
  handleValidation,
  ctrl.deleteReservation
);

module.exports = router;
