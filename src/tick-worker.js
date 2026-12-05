// Timer in a worker: not throttled like timers in a hidden page, so tracking keeps its frame rate in the background.
let id = null;
onmessage = (e) => {
  clearInterval(id);
  if (e.data?.type === 'start') id = setInterval(() => postMessage(0), e.data.ms);
};
