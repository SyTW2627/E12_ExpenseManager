import express from 'express';
import {
  deleteNotification,
  getNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from '../controllers/notificationController.js';

export const notificationRouter = express.Router();

notificationRouter.get('/notifications', getNotifications);
notificationRouter.patch('/notifications/read-all', markAllNotificationsAsRead);
notificationRouter.patch('/notifications/:id/read', markNotificationAsRead);
notificationRouter.delete('/notifications/:id', deleteNotification);