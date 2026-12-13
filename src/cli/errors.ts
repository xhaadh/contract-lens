import { ContractLensError } from '../errors.js';

/** Thrown when the configuration file can't be found, read or used. */
export class ConfigFileError extends ContractLensError {}

/** Thrown when a report file can't be used, for example because it would overwrite the contract. */
export class ReportFileError extends ContractLensError {}
