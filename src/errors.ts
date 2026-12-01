/**
 * The base class for every error that ContractLens throws on purpose.
 *
 * Code that uses ContractLens can catch `ContractLensError` to tell expected
 * problems, such as a missing file or an invalid document, apart from bugs.
 */
export class ContractLensError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    // Use the real class name, such as "OpenApiFileError", in messages and stack traces.
    this.name = new.target.name;
  }
}
