/**
 * Compliance Service API Gateway
 * Forwards requests to Compliance Service with read/write RBAC enforcement
 */

import { NextRequest } from 'next/server';
import {
  createRouteHandler,
  extractServicePath,
  forwardRequest,
  requireServiceRole,
} from '@/lib/api/routeHandler';
import { getServiceUrl } from '@/lib/services';
import { RequestContext, UserRole } from '@/lib/types/services';

const serviceUrl = getServiceUrl('compliance');

const readAllowedRoles = [
  UserRole.STUDENT,
  UserRole.COACH,
  UserRole.ADVISOR,
  UserRole.COMPLIANCE,
  UserRole.STAFF,
  UserRole.ADMIN,
] as const;

const writeAllowedRoles = [
  UserRole.COMPLIANCE,
  UserRole.ADMIN,
  UserRole.STAFF,
  UserRole.ADVISOR,
] as const;

async function forwardComplianceRead(
  request: NextRequest,
  context: RequestContext | null,
  params: any
) {
  requireServiceRole(context, readAllowedRoles, 'compliance');
  const path = extractServicePath('compliance', params);
  return forwardRequest(serviceUrl, path, request, context);
}

async function forwardComplianceWrite(
  request: NextRequest,
  context: RequestContext | null,
  params: any
) {
  requireServiceRole(context, writeAllowedRoles, 'compliance');
  const path = extractServicePath('compliance', params);
  return forwardRequest(serviceUrl, path, request, context);
}

// GET /api/compliance/*
export const GET = createRouteHandler(forwardComplianceRead, { serviceName: 'compliance' });

// POST /api/compliance/*
export const POST = createRouteHandler(forwardComplianceWrite, { serviceName: 'compliance' });

// PUT /api/compliance/*
export const PUT = createRouteHandler(forwardComplianceWrite, { serviceName: 'compliance' });

// PATCH /api/compliance/*
export const PATCH = createRouteHandler(forwardComplianceWrite, { serviceName: 'compliance' });

// DELETE /api/compliance/*
export const DELETE = createRouteHandler(forwardComplianceWrite, { serviceName: 'compliance' });

// OPTIONS (CORS preflight)
export async function OPTIONS(request: NextRequest) {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}
