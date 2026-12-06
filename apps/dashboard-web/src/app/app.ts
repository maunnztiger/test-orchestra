import { Component, DestroyRef, inject, OnInit, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { exhaustMap, switchMap, takeWhile, timer } from 'rxjs';

import { TestRuns } from './services/test-runs';
import { Executions } from './services/executions';
import { TestRun } from './models/test-run.model';
import { Execution } from './models/execution.model';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [DatePipe, DecimalPipe],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App implements OnInit {
  private readonly testRunsService = inject(TestRuns);
  private readonly executionsService = inject(Executions);
  private readonly destroyRef = inject(DestroyRef);

  readonly runs = signal<TestRun[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);

  readonly activeExecution = signal<Execution | null>(null);
  readonly executionPending = signal(false);
  readonly executionError = signal<string | null>(null);
  readonly openMenu = signal<number | null>(null);

  ngOnInit(): void {
    this.loadRuns();
  }

  loadRuns(): void {
    this.error.set(null);

    this.testRunsService
      .getRuns()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (data) => {
          this.runs.set(data);
          this.loading.set(false);
        },
        error: (err) => {
          console.error('Failed to load runs:', err);
          this.error.set('Testläufe konnten nicht geladen werden.');
          this.loading.set(false);
        },
      });
  }

  toggleMenu(index: number): void {
    this.openMenu.update((current) => (current === index ? null : index));
  }

  runAgain(run: TestRun): void {
    this.openMenu.set(null);

    if (this.executionPending()) {
      return;
    }

    this.executionError.set(null);
    this.activeExecution.set(null);
    this.executionPending.set(true);

    this.executionsService
      .startExecution(run.feature)
      .pipe(
        switchMap((execution) => {
          this.activeExecution.set(execution);

          return timer(0, 1000).pipe(
            exhaustMap(() => this.executionsService.getExecution(execution.id)),
            takeWhile(
              (current) => current.status === 'queued' || current.status === 'running',
              true,
            ),
          );
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (execution) => {
          this.activeExecution.set(execution);

          if (execution.status === 'completed') {
            this.executionPending.set(false);
            this.loadRuns();
          }

          if (execution.status === 'error') {
            this.executionPending.set(false);
            this.executionError.set(execution.error ?? 'Testausführung fehlgeschlagen.');
          }
        },
        error: (err) => {
          console.error('Execution request failed:', err);
          this.executionPending.set(false);
          this.executionError.set('Der Ausführungsstatus konnte nicht ermittelt werden.');
        },
      });
  }
}
