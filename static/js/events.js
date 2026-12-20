// Lets modules react to each other's changes without importing each other.

const handlers = {};

export function on(name, handler) {
  (handlers[name] ??= []).push(handler);
}

// Handlers run right away, in the order they were added.
export function emit(name, detail) {
  (handlers[name] || []).forEach((handler) => handler(detail));
}
