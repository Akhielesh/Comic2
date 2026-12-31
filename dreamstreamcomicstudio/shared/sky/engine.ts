// The one door to astronomy-engine (MIT). Its package does not say that its module file is a module, so the development
// server reads it the old way and finds every name under `default`; everywhere else the names are there directly.
import * as lib from 'astronomy-engine';

const engine = (Reflect.get(lib, 'default') as typeof lib | undefined) ?? lib;
export const {
  AngleFromSun, Body, Constellation, Equator, EquatorFromVector, GeoVector, Horizon, Illumination, JupiterMoons, MakeTime, MoonPhase, NextLocalSolarEclipse, NextLunarEclipse, NextMoonQuarter,
  Observer, PairLongitude, RotateVector, RotationAxis, Rotation_EQJ_EQD, SearchAltitude, SearchHourAngle, SearchLocalSolarEclipse, SearchLunarEclipse, SearchMoonQuarter, SearchRiseSet, SearchSunLongitude
} = engine;
export type BodyName = lib.Body;
