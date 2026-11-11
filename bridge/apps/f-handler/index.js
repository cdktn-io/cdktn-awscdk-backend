// App F user handler for the cr.Provider framework (onEvent). Returns Data the stack reads with getAttString.
exports.handler = async (event) => {
  const p = event.ResourceProperties;
  return {
    PhysicalResourceId: `greeting-${p.Name}`,
    Data: { Message: `${p.Greeting}, ${p.Name} (count=${p.Count}, typeof=${typeof p.Count})` },
  };
};
