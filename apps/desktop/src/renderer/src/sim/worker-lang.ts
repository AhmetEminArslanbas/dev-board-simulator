import { isLang, setLang } from '@sim/core';

// The worker has its own module state; the renderer passes its language as the worker name.
if (isLang(self.name)) setLang(self.name);
