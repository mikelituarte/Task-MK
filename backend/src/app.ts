import express, { type Express } from 'express';

// Esqueleto de F0: F1 añade la tubería completa (plan-backend §3.7).
export const createApp = (): Express => {
  const app = express();
  app.disable('x-powered-by');
  return app;
};
