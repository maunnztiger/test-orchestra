import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { TestRuns } from './test-runs';

describe('TestRuns', () => {
  let service: TestRuns;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });

    service = TestBed.inject(TestRuns);
    httpTesting = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('should fetch test runs', () => {
    service.getRuns().subscribe((runs) => {
      expect(runs).toEqual([]);
    });

    const request = httpTesting.expectOne('/api/runs');

    expect(request.request.method).toBe('GET');

    request.flush([]);
  });
});
