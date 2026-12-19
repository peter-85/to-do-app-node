#!/usr/bin/env -S node
import type { Contract as End } from '../../snapshots/33465206c9b6bae8b75dafdd5049200720b94ef26803ff4a8b08dd280b97149b/contract';
import endContract from '../../snapshots/33465206c9b6bae8b75dafdd5049200720b94ef26803ff4a8b08dd280b97149b/contract.json' with { type: 'json' };
import type { Contract as Start } from '../../snapshots/d3088eb2232fe22613f750a5738c02c042be255229cad742ed1865b676464d93/contract';
import startContract from '../../snapshots/d3088eb2232fe22613f750a5738c02c042be255229cad742ed1865b676464d93/contract.json' with { type: 'json' };
import { Migration, MigrationCLI } from '@prisma/orm-postgres/migration';

export default class M extends Migration<Start, End> {
  override readonly startContractJson = startContract;
  override readonly endContractJson = endContract;

  override get operations() {
    return [
      this.addUnique({
        schema: 'public',
        table: 'Todo',
        constraint: 'Todo_userId_task_key',
        columns: ['userId', 'task'],
      }),
    ];
  }
}

MigrationCLI.run(import.meta.url, M);
