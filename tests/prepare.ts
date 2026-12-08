// Lets React's act() flush effects in jsdom.
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);
