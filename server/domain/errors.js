'use strict';

/* Domain/application errors carry the HTTP status the inbound adapter should
   use, without either layer knowing about Express. */
class DomainError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'DomainError';
    this.status = status;
  }
}

module.exports = {DomainError};
