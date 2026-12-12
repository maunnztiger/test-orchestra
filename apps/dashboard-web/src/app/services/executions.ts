import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

import { Execution, ExecutionRequest } from '../models/execution.model';

@Injectable({
  providedIn: 'root',
})
export class Executions {
  private readonly http = inject(HttpClient);
  private readonly apiUrl = '/api/executions';

  startExecution(feature: string): Observable<Execution> {
    const request: ExecutionRequest = { feature };

    return this.http.post<Execution>(this.apiUrl, request);
  }

  getExecution(id: string): Observable<Execution> {
    return this.http.get<Execution>(`${this.apiUrl}/${encodeURIComponent(id)}`);
  }
}
