// Lets React's act() flush effects in jsdom.
Reflect.set(globalThis, "IS_REACT_ACT_ENVIRONMENT", true);

// How a build counts the library's reads is a global here, so a test can turn it on.
Reflect.set(globalThis, "__QL_QA_LIBRARY_ACCESS__", "");
// And so is the panel's look.
Reflect.set(globalThis, "__QL_QA_PANEL__", "");
