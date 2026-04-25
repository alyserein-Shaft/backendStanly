import { Injectable, NestInterceptor, ExecutionContext, CallHandler, Logger } from '@nestjs/common';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

@Injectable()
export class PerformanceInterceptor implements NestInterceptor {
  private readonly logger = new Logger(PerformanceInterceptor.name);

  intercept(context: ExecutionContext, next: CallHandler): Observable<any> {
    const request = context.switchToHttp().getRequest();
    const { method, url } = request;
    const startTime = Date.now();

    return next.handle().pipe(
      tap(() => {
        const endTime = Date.now();
        const duration = endTime - startTime;

        if (duration > 1000) {
          // Log slow requests (>1s)
          this.logger.warn(`Slow request detected: ${method} ${url} took ${duration}ms`);
        } else if (duration > 5000) {
          // Error for very slow requests (>5s)
          this.logger.error(`Very slow request: ${method} ${url} took ${duration}ms`);
        }
      }),
    );
  }
}
