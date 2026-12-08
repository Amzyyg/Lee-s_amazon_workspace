// Display-currency vocabulary shared by every money page. The wire shapes are the ones introduced for sales; the
// server owns rates, direction and rounding, the client only requests a currency and reports what was really applied.
import {
  SALES_DISPLAY_CURRENCIES,
  type SalesConversion,
  type SalesConversionCapability,
  type SalesDisplayCurrency,
} from './sales'

/** 'original' keeps each row's source currency; the others ask the server to convert. */
export type DisplayCurrency = SalesDisplayCurrency
export const DISPLAY_CURRENCIES: readonly DisplayCurrency[] = SALES_DISPLAY_CURRENCIES
/** User decision: converted CNY is the default presentation on every money page. */
export const DEFAULT_DISPLAY_CURRENCY: DisplayCurrency = 'CNY'

/** Server statement of the conversion really applied to a response. */
export type Conversion = SalesConversion
/** Server capability published in the options response of an endpoint family. */
export type ConversionCapability = SalesConversionCapability

/** Capability used when an options response does not publish one: conversion stays off, never assumed. */
export const NO_CONVERSION: ConversionCapability = { state: 'unavailable', currencies: [], rateAsOf: null, unavailableReason: null }
