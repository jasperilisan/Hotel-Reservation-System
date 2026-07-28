const express = require('express');
const { body, param, query } = require('express-validator');
const { handleValidation } = require('../middleware/validate');
const { requireAuth, requireRole } = require('../middleware/auth');
const ctrl = require('../controllers/rooms.controller');

const router = express.Router();

const roomTypeValues = ['single', 'double', 'suite', 'deluxe'];
const roomStatusValues = ['available', 'maintenance', 'inactive'];

router.get(
  '/',
  [
    query('status').optional().isIn(roomStatusValues).withMessage('Invalid status filter.'),
    query('room_type').optional().isIn(roomTypeValues).withMessage('Invalid room type filter.'),
  ],
  handleValidation,
  ctrl.listRooms
);

router.get(
  '/:id',
  [param('id').isInt({ min: 1 }).withMessage('Invalid room id.')],
  handleValidation,
  ctrl.getRoom
);

router.post(
  '/',
  requireAuth,
  requireRole('admin', 'staff'),
  [
    body('room_number').trim().notEmpty().withMessage('Room number is required.'),
    body('room_type').isIn(roomTypeValues).withMessage('Invalid room type.'),
    body('price_per_night').isFloat({ min: 0 }).withMessage('Price must be a positive number.'),
    body('capacity').isInt({ min: 1 }).withMessage('Capacity must be at least 1.'),
    body('description').optional().trim().isLength({ max: 1000 }),
    body('status').optional().isIn(roomStatusValues),
  ],
  handleValidation,
  ctrl.createRoom
);

router.put(
  '/:id',
  requireAuth,
  requireRole('admin', 'staff'),
  [
    param('id').isInt({ min: 1 }).withMessage('Invalid room id.'),
    body('room_number').optional().trim().notEmpty(),
    body('room_type').optional().isIn(roomTypeValues).withMessage('Invalid room type.'),
    body('price_per_night').optional().isFloat({ min: 0 }),
    body('capacity').optional().isInt({ min: 1 }),
    body('description').optional().trim().isLength({ max: 1000 }),
    body('status').optional().isIn(roomStatusValues),
  ],
  handleValidation,
  ctrl.updateRoom
);

router.delete(
  '/:id',
  requireAuth,
  requireRole('admin'),
  [param('id').isInt({ min: 1 }).withMessage('Invalid room id.')],
  handleValidation,
  ctrl.deleteRoom
);

module.exports = router;
