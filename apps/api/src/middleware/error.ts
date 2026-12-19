import type { NextFunction, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError } from 'zod';
import { errorCodes } from '@lifepilot/shared';
import { env } from '../config/env';
import { ApiError, fromZodError } from '../lib/http';

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({
    error: { code: errorCodes.NOT_FOUND, message: 'Endpoint not found.', requestId: req.requestId, path: req.path },
  });
}

export function errorHandler(error: unknown, req: Request, res: Response, _next: NextFunction) {
  if (res.headersSent) return;

  if (error instanceof ApiError) {
    return res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.fieldErrors ? { fieldErrors: error.fieldErrors } : {}),
        ...(error.details !== undefined ? { details: error.details } : {}),
        requestId: req.requestId,
      },
    });
  }

  if (error instanceof ZodError) {
    const apiError = fromZodError(error);
    return res.status(apiError.status).json({
      error: {
        code: apiError.code,
        message: apiError.message,
        fieldErrors: apiError.fieldErrors,
        requestId: req.requestId,
      },
    });
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return res.status(409).json({
        error: { code: errorCodes.DUPLICATE, message: 'A record with these details already exists.', requestId: req.requestId },
      });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({
        error: { code: errorCodes.NOT_FOUND, message: 'Resource not found.', requestId: req.requestId },
      });
    }
    if (error.code === 'P2003') {
      return res.status(400).json({
        error: { code: errorCodes.VALIDATION_ERROR, message: 'A referenced record does not exist or is in use.', requestId: req.requestId },
      });
    }
  }

  if (error instanceof SyntaxError && 'body' in error) {
    return res.status(400).json({
      error: { code: errorCodes.VALIDATION_ERROR, message: 'Invalid JSON body.', requestId: req.requestId },
    });
  }

  console.error(`[${req.requestId}] Unhandled error:`, error);
  return res.status(500).json({
    error: {
      code: errorCodes.INTERNAL_ERROR,
      message: 'Something went wrong on our side. Please try again.',
      requestId: req.requestId,
      ...(env.nodeEnv !== 'production' && error instanceof Error ? { details: error.message } : {}),
    },
  });
}
