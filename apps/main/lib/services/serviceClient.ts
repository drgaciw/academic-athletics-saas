/**
 * Base Service Client
 * Provides HTTP client with retry logic, timeout, SSRF/header hardening, and error handling
 */

import { RequestContext } from '../types/services';
import { logServiceCall, logServiceResponse } from '../middleware/logging';
import { ServiceError } from '../middleware/errorHandler';

const IDEMPOTENT_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export interface ServiceConfig {
  baseUrl: string;
  timeout?: number;
  retries?: number;
  retryDelay?: number;
}

export interface RequestOptions {
  method?: 'GET' | 'HEAD' | 'OPTIONS' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  headers?: Record<string, string>;
  body?: any;
  timeout?: number;
  retries?: number;
  stream?: boolean;
}

/**
 * Base HTTP client for microservices
 */
export class ServiceClient {
  private config: Required<ServiceConfig>;
  private serviceName: string;

  constructor(serviceName: string, config: ServiceConfig) {
    this.serviceName = serviceName;
    this.config = {
      baseUrl: config.baseUrl,
      timeout: config.timeout || 30000, // 30 seconds default
      retries: config.retries || 3,
      retryDelay: config.retryDelay || 1000, // 1 second default
    };
  }

  /**
   * Resolves endpoint against baseUrl and verifies same-origin to prevent SSRF
   */
  private resolveSameOriginUrl(endpoint: string): string {
    let base: URL;
    let target: URL;
    try {
      base = new URL(this.config.baseUrl);
      target = new URL(endpoint, base);
    } catch {
      throw new ServiceError(
        `${this.serviceName} invalid request URL`,
        400,
        this.serviceName
      );
    }

    if (target.origin !== base.origin) {
      throw new ServiceError(
        `${this.serviceName} cross-origin request blocked`,
        400,
        this.serviceName
      );
    }

    return target.toString();
  }

  /**
   * Makes HTTP request with retry logic for idempotent methods only
   */
  async request<T = any>(
    endpoint: string,
    options: RequestOptions = {},
    context?: RequestContext
  ): Promise<T> {
    const url = this.resolveSameOriginUrl(endpoint);
    const method = options.method || 'GET';
    const timeout = options.timeout || this.config.timeout;
    const isIdempotent = IDEMPOTENT_METHODS.has(method);
    const maxRetries = isIdempotent
      ? (options.retries ?? this.config.retries)
      : 0;

    logServiceCall(this.serviceName, endpoint, method, context);

    let lastError: Error | null = null;
    const startTime = Date.now();

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeout);

      try {
        // Normalize headers with Headers to prevent case-spoofed overrides
        const headers = new Headers(options.headers);
        if (!headers.has('content-type')) {
          headers.set('Content-Type', 'application/json');
        }
        headers.set('X-Service-Name', this.serviceName);

        // Always overwrite trusted identity/correlation headers when context is provided
        if (context) {
          headers.set('X-Correlation-Id', context.correlationId);
          headers.set('X-User-Id', context.userId);
          headers.set('X-User-Role', context.role);
        }

        const response = await fetch(url, {
          method,
          headers,
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
          signal: controller.signal,
          redirect: 'manual',
        });

        const duration = Date.now() - startTime;
        logServiceResponse(this.serviceName, response.status, duration, context);

        if (!response.ok) {
          throw new ServiceError(
            `${this.serviceName} request failed: ${response.statusText}`,
            response.status,
            this.serviceName
          );
        }

        // Handle streaming responses
        if (options.stream) {
          return response.body as any;
        }

        // Handle empty responses
        const contentType = response.headers.get('content-type');
        if (!contentType?.includes('application/json')) {
          return null as any;
        }

        return await response.json();
      } catch (error) {
        lastError = error as Error;

        // Don't retry on 4xx errors (client errors)
        if (error instanceof ServiceError && error.statusCode < 500) {
          throw error;
        }

        // Don't retry on timeout/abort errors
        if (
          error instanceof Error &&
          (error.name === 'AbortError' || error.name === 'TimeoutError')
        ) {
          throw new ServiceError(
            `${this.serviceName} request timeout after ${timeout}ms`,
            504,
            this.serviceName
          );
        }

        // Wait before retry (only reached for idempotent methods with remaining attempts)
        if (attempt < maxRetries) {
          await this.delay(this.config.retryDelay * Math.pow(2, attempt));
        }
      } finally {
        clearTimeout(timeoutId);
      }
    }

    // All retries exhausted
    throw new ServiceError(
      `${this.serviceName} request failed after ${maxRetries} retries: ${lastError?.message}`,
      503,
      this.serviceName
    );
  }

  /**
   * GET request
   */
  async get<T = any>(
    endpoint: string,
    context?: RequestContext
  ): Promise<T> {
    return this.request<T>(endpoint, { method: 'GET' }, context);
  }

  /**
   * POST request
   */
  async post<T = any>(
    endpoint: string,
    body: any,
    context?: RequestContext
  ): Promise<T> {
    return this.request<T>(endpoint, { method: 'POST', body }, context);
  }

  /**
   * PUT request
   */
  async put<T = any>(
    endpoint: string,
    body: any,
    context?: RequestContext
  ): Promise<T> {
    return this.request<T>(endpoint, { method: 'PUT', body }, context);
  }

  /**
   * PATCH request
   */
  async patch<T = any>(
    endpoint: string,
    body: any,
    context?: RequestContext
  ): Promise<T> {
    return this.request<T>(endpoint, { method: 'PATCH', body }, context);
  }

  /**
   * DELETE request
   */
  async delete<T = any>(
    endpoint: string,
    context?: RequestContext
  ): Promise<T> {
    return this.request<T>(endpoint, { method: 'DELETE' }, context);
  }

  /**
   * Streaming request (for AI service)
   */
  async stream(
    endpoint: string,
    body: any,
    context?: RequestContext
  ): Promise<ReadableStream<Uint8Array>> {
    return this.request<ReadableStream<Uint8Array>>(
      endpoint,
      { method: 'POST', body, stream: true },
      context
    );
  }

  /**
   * Delay helper for retries
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  /**
   * Health check
   */
  async healthCheck(): Promise<{ status: 'healthy' | 'unhealthy' }> {
    try {
      const response = await fetch(this.resolveSameOriginUrl('/health'), {
        method: 'GET',
        signal: AbortSignal.timeout(5000),
        redirect: 'manual',
      });

      return {
        status: response.ok ? 'healthy' : 'unhealthy',
      };
    } catch {
      return { status: 'unhealthy' };
    }
  }
}

/**
 * Get service base URL from environment
 */
export function getServiceUrl(serviceName: string): string {
  const envKey = `${serviceName.toUpperCase()}_SERVICE_URL`;
  const url = process.env[envKey];

  if (!url) {
    // Fallback to Vercel deployment URL pattern
    const vercelUrl = process.env.VERCEL_URL;
    if (vercelUrl) {
      return `https://${serviceName}-service.${vercelUrl}`;
    }

    // Development fallback
    return `http://localhost:${getDefaultPort(serviceName)}`;
  }

  return url;
}

/**
 * Default ports for development
 */
function getDefaultPort(serviceName: string): number {
  const ports: Record<string, number> = {
    user: 3011,
    advising: 3012,
    compliance: 3003,
    monitoring: 3004,
    support: 3005,
    integration: 3006,
    ai: 3007,
    coach: 3008,
  };

  return ports[serviceName] || 3000;
}
