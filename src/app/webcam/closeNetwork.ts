import { guard } from './guard';

// This runs before anything of the library, because the worker names it first.
guard(self as unknown as Parameters<typeof guard>[0]);
