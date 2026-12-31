// The cards of a journey in the gallery: money, departures, flights, passes, phrases and a day out. The data is in roadDemo.ts.
import React from 'react';
import { CurrencyConverter } from '../artifacts/CurrencyConverter';
import { DepartureBoardCard } from '../artifacts/DepartureBoardCard';
import { FlightStatus } from '../artifacts/FlightStatus';
import { BoardingPass } from '../artifacts/BoardingPass';
import { TripBudget } from '../artifacts/TripBudget';
import { LocalCheatsheet } from '../artifacts/LocalCheatsheet';
import { LoyaltyWallet } from '../artifacts/LoyaltyWallet';
import { ItineraryCard } from '../artifacts/ItineraryCard';
import { barePass, cancelledFlight, dayOut, dollarsToYen, eveningFlight, harbourBoard, japanBudget, oldBoard, oldSheet, overBudget, pacificFlight, poundsToDong, savedTrip, sevenPrograms, threePrograms, tokyoPass, tokyoSheet } from './roadDemo';

interface RoadDemo {
  title: string;
  type: string;
  category: 'Travel & life' | 'World & media';
  state?: true;
  label?: string;
  line?: string;
  prompt?: string;
  node: React.ReactNode;
}

export const ROAD_DEMOS: RoadDemo[] = [
  { title: 'Currency converter (type on either side, today against its year, what your card adds, a table to keep)', type: 'currency_converter', category: 'Travel & life', node: <CurrencyConverter data={dollarsToYen()} /> },
  { title: 'Currency converter (large amounts, a card with only the past month)', type: 'currency_converter', category: 'Travel & life', state: true, node: <CurrencyConverter data={poundsToDong()} /> },
  { title: 'Departure board (minutes to go, delays and changed platforms, what you can still catch, what goes instead)', type: 'departure_board', category: 'Travel & life', node: <DepartureBoardCard data={harbourBoard()} /> },
  { title: 'Departure board (read a while ago, a cancelled one with nothing else going there)', type: 'departure_board', category: 'Travel & life', state: true, node: <DepartureBoardCard data={oldBoard()} /> },
  { title: 'Flight tracker (the way with the plane on it, both airports, a connection, the map)', type: 'flight_status', category: 'Travel & life', node: <FlightStatus data={pacificFlight()} /> },
  { title: 'Flight tracker (late tonight: when to set out)', type: 'flight_status', category: 'Travel & life', state: true, node: <FlightStatus data={eveningFlight()} /> },
  { title: 'Flight tracker (cancelled)', type: 'flight_status', category: 'Travel & life', state: true, node: <FlightStatus data={cancelledFlight()} /> },
  { title: 'Flight tracker (no live data source)', type: 'flight_status', category: 'Travel & life', state: true, node: <FlightStatus data={{ airline: 'United', flightNumber: 'UA2402', live: false, unavailable: true }} /> },
  { title: 'Boarding pass (the figures somebody asks for, a view for the gate, the airline’s own pass kept in the browser)', type: 'boarding_pass', category: 'Travel & life', node: <BoardingPass data={tokyoPass()} /> },
  { title: 'Boarding pass (delayed, with no gate or seat yet)', type: 'boarding_pass', category: 'Travel & life', state: true, node: <BoardingPass data={barePass()} /> },
  { title: 'Trip budget (what a day may cost, by day and by kind, in two currencies, with a line to add)', type: 'trip_budget', category: 'Travel & life', node: <TripBudget data={japanBudget()} /> },
  { title: 'Trip budget (over it, with no days known)', type: 'trip_budget', category: 'Travel & life', state: true, node: <TripBudget data={overBudget()} /> },
  { title: 'Cheat sheet (phrases to show large or hear, numbers to tap, does the plug fit)', type: 'local_cheatsheet', category: 'Travel & life', node: <LocalCheatsheet data={tokyoSheet()} /> },
  { title: 'Cheat sheet (a country without a checked number to call)', type: 'local_cheatsheet', category: 'Travel & life', state: true, node: <LocalCheatsheet data={oldSheet()} /> },
  { title: 'Loyalty programs (what expires first, tiers on one scale, points or money)', type: 'loyalty_wallet', category: 'Travel & life', node: <LoyaltyWallet data={threePrograms()} /> },
  { title: 'Loyalty programs (seven, with little known about them)', type: 'loyalty_wallet', category: 'Travel & life', state: true, node: <LoyaltyWallet data={sevenPrograms()} /> },
  { title: 'A day out (when to leave, what closes too early, running late, rain, the map)', type: 'itinerary', category: 'World & media', node: <ItineraryCard data={dayOut()} /> },
  { title: 'A trip with several days, saved earlier (no hours or ways looked up)', type: 'itinerary', category: 'World & media', state: true, node: <ItineraryCard data={savedTrip()} /> }
];
