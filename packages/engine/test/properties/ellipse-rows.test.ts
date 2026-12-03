// M11-16 (E-006): an ellipse's Geometry rows as AutoCAD 2024's Properties palette lists them:
// Center X/Y, Major radius and Minor radius (editable), Radius ratio, Start angle and End angle
// (editable), Area. A radius keeps the other one, so the ratio follows; a minor radius longer
// than the major or a major shorter than the minor is refused, as an ellipse's ratio is at most
// 1 (AutoCAD's documented range for DXF 40; swapping the axes instead is not documented).
import { describe, expect, it } from 'vitest';
import {
  DocumentModel,
  PromptBus,
  builtinCommands,
  propertySheet,
  type BusEvent,
  type EntityGeometry,
  type PropertyRow,
  type PropertySheet,
} from '../../src/index';
import { entityInit, sampleInit } from '../model/fixtures';

type EllipseGeom = Extract<EntityGeometry, { kind: 'ELLIPSE' }>;

/** E-006's ellipse: `ELLIPSE C 150,50 170,50 5`. */
const ELLIPSE: EllipseGeom = {
  kind: 'ELLIPSE',
  center: { x: 150, y: 50 },
  majorAxis: { x: 20, y: 0 },
  ratio: 0.25,
  startParam: 0,
  endParam: 2 * Math.PI,
};

function setup(geom: EllipseGeom = ELLIPSE) {
  const base = sampleInit();
  const model = DocumentModel.create({ ...base, entities: [entityInit('60', geom)] });
  const bus = new PromptBus({
    model,
    registry: builtinCommands(),
    view: { request: () => Promise.resolve({ ok: true }) },
  });
  const log: string[] = [];
  bus.on((e: BusEvent) => {
    if (e.type === 'log') log.push(e.line);
  });
  const g = () => model.entityByHandle('60')!.geom as EllipseGeom;
  const sheet = () => propertySheet(model, [model.entityByHandle('60')!.id]);
  return { model, bus, log, g, sheet };
}

const rowOf = (sheet: PropertySheet, label: string): PropertyRow => {
  const r = sheet.sections.flatMap((s) => s.rows).find((x) => x.label === label);
  if (!r) throw new Error(`no row ${label}`);
  return r;
};

describe('an ellipse in the Properties palette', () => {
  it('lists the rows AutoCAD does, the radii and angles editable', () => {
    const s = setup();
    const geometry = s.sheet().sections.find((x) => x.title === 'Geometry')!;
    expect(geometry.rows.map((r) => r.label)).toEqual([
      'Center X',
      'Center Y',
      'Major radius',
      'Minor radius',
      'Radius ratio',
      'Start angle',
      'End angle',
      'Area',
    ]);
    expect(rowOf(s.sheet(), 'Major radius')).toMatchObject({ value: 20 });
    expect(rowOf(s.sheet(), 'Major radius').readOnly).toBeFalsy();
    expect(rowOf(s.sheet(), 'Minor radius')).toMatchObject({ value: 5 });
    expect(rowOf(s.sheet(), 'Minor radius').readOnly).toBeFalsy();
    expect(rowOf(s.sheet(), 'Radius ratio')).toMatchObject({ value: 0.25, readOnly: true });
    expect(rowOf(s.sheet(), 'Start angle')).toMatchObject({ value: 0, kind: 'angle' });
    expect(rowOf(s.sheet(), 'End angle').value).toBeCloseTo(2 * Math.PI, 12);
    // LIST's 314.1593.
    expect(rowOf(s.sheet(), 'Area')).toMatchObject({ kind: 'area', readOnly: true });
    expect(rowOf(s.sheet(), 'Area').value as number).toBeCloseTo(100 * Math.PI, 9);
  });

  it('a major radius keeps the minor one and the direction; a minor radius keeps the major', async () => {
    const s = setup();
    await s.bus.selectAll();
    await s.bus.setProperty({ key: 'majorRadius', value: '40' });
    expect(s.g().majorAxis).toEqual({ x: 40, y: 0 });
    expect(s.g().ratio).toBeCloseTo(0.125, 12);
    expect(s.g().center).toEqual({ x: 150, y: 50 });
    await s.bus.setProperty({ key: 'minorRadius', value: '10' });
    expect(s.g().majorAxis).toEqual({ x: 40, y: 0 });
    expect(s.g().ratio).toBeCloseTo(0.25, 12);
    expect(rowOf(s.sheet(), 'Area').value as number).toBeCloseTo(400 * Math.PI, 9);
  });

  it('refuses a minor radius over the major, a major under the minor, and 0 or less', async () => {
    const s = setup();
    await s.bus.selectAll();
    for (const [key, value] of [
      ['minorRadius', '25'],
      ['majorRadius', '4'],
      ['majorRadius', '0'],
      ['minorRadius', '-5'],
      ['minorRadius', 'abc'],
    ] as const) {
      await s.bus.setProperty({ key, value });
    }
    expect(s.log.filter((l) => l === 'Invalid input.')).toHaveLength(5);
    expect(s.g()).toEqual(ELLIPSE);
    // A minor radius equal to the major makes a circle-shaped ellipse, ratio 1.
    await s.bus.setProperty({ key: 'minorRadius', value: '20' });
    expect(s.g().ratio).toBe(1);
  });

  it('the angles make an elliptical arc, whose area is the region its chord closes', async () => {
    const s = setup();
    await s.bus.selectAll();
    await s.bus.setProperty({ key: 'startAngle', value: '90' });
    expect(s.g().startParam).toBeCloseTo(Math.PI / 2, 12);
    expect(s.g().endParam).toBeCloseTo(2 * Math.PI, 12);
    await s.bus.setProperty({ key: 'endAngle', value: '270' });
    expect(s.g().endParam).toBeCloseTo((3 * Math.PI) / 2, 12);
    // Half the ellipse: half its area, the chord through the centre.
    expect(rowOf(s.sheet(), 'Area').value as number).toBeCloseTo(50 * Math.PI, 9);
    // An end angle equal to the start closes it again into the whole ellipse.
    await s.bus.setProperty({ key: 'endAngle', value: '90' });
    expect(rowOf(s.sheet(), 'Area').value as number).toBeCloseTo(100 * Math.PI, 9);
  });
});
