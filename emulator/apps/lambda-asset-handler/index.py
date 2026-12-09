# Returns a fixed marker, so an invoke shows that the code published by the CDK CLI is the code that runs.
def handler(event, context):
    return {"marker": "cli-published-asset", "value": event.get("value")}
