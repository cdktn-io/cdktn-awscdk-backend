# CloudFormation custom-resource handler: echoes the Value property and the request type back in Data.
# No SDK: the response is a plain urllib PUT to the presigned ResponseURL (as cfn-response does).
import json
import urllib.request


def handler(event, context):
    props = event.get("ResourceProperties", {})
    body = {
        "Status": "SUCCESS",
        "PhysicalResourceId": event.get("PhysicalResourceId") or "t1-echo",
        "StackId": event["StackId"],
        "RequestId": event["RequestId"],
        "LogicalResourceId": event["LogicalResourceId"],
        "Data": {"Echo": "%s-%s" % (props.get("Value", ""), event["RequestType"])},
    }
    data = json.dumps(body).encode()
    req = urllib.request.Request(event["ResponseURL"], data=data, method="PUT",
                                 headers={"Content-Type": "", "Content-Length": str(len(data))})
    with urllib.request.urlopen(req) as resp:
        print("response PUT status", resp.status)
