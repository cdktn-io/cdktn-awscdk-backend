/**
 * App C: a Step Functions state machine built from several tasks/fragments: LambdaInvoke (inline code),
 * SqsSendMessage, DynamoPutItem, a Choice and a Parallel; grants accumulate in the state machine role's
 * DefaultPolicy. Interop: the state machine ARN → native terraform_data (aws-cdk → cdktn); a
 * terraform_data value → a Lambda environment variable via toCdk (cdktn → aws-cdk).
 */
import * as cdk from 'aws-cdk-lib';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as sqs from 'aws-cdk-lib/aws-sqs';
import * as ddb from 'aws-cdk-lib/aws-dynamodb';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import { DataResource, TerraformOutput } from 'cdktn';
import { terraformStackFor, toCdk } from '@cdktn/awscdk-backend';

export function build(app: cdk.App, _variant: string, tf: boolean) {
  const stack = new cdk.Stack(app, 'SfnApp', { tags: { Project: 'bridge2' } });
  let greeting = 'hello';
  if (tf) {
    const seed = new DataResource(terraformStackFor(stack), 'Greeting', { input: { text: 'hello-from-tf' } });
    greeting = toCdk.string(seed.getStringAttribute('output.text'));
  }
  const fn = new lambda.Function(stack, 'Worker', {
    runtime: lambda.Runtime.NODEJS_20_X,
    handler: 'index.handler',
    code: lambda.Code.fromInline('exports.handler = async (e) => ({ status: "SUCCEEDED", msg: `${process.env.GREETING} ${e.execName}` });'),
    environment: { GREETING: greeting },
    timeout: cdk.Duration.seconds(10),
  });
  const queue = new sqs.Queue(stack, 'Out');
  const table = new ddb.Table(stack, 'Runs', {
    partitionKey: { name: 'id', type: ddb.AttributeType.STRING },
    billingMode: ddb.BillingMode.PAY_PER_REQUEST,
    removalPolicy: cdk.RemovalPolicy.DESTROY,
  });

  const invoke = new tasks.LambdaInvoke(stack, 'Invoke', {
    lambdaFunction: fn,
    payload: sfn.TaskInput.fromObject({ execName: sfn.JsonPath.executionName }),
    resultSelector: { status: sfn.JsonPath.stringAt('$.Payload.status'), msg: sfn.JsonPath.stringAt('$.Payload.msg') },
  });
  const send = new tasks.SqsSendMessage(stack, 'Send', {
    queue,
    messageBody: sfn.TaskInput.fromJsonPathAt('$.msg'),
    resultPath: sfn.JsonPath.DISCARD,
  });
  const put = new tasks.DynamoPutItem(stack, 'Record', {
    table,
    item: {
      id: tasks.DynamoAttributeValue.fromString(sfn.JsonPath.executionName),
      status: tasks.DynamoAttributeValue.fromString(sfn.JsonPath.stringAt('$.status')),
    },
    resultPath: sfn.JsonPath.DISCARD,
  });
  const fanout = new sfn.Parallel(stack, 'Fanout').branch(send).branch(put);
  const done = new sfn.Succeed(stack, 'Done');
  const failed = new sfn.Fail(stack, 'Failed', { cause: 'worker did not succeed' });
  const definition = invoke.next(
    new sfn.Choice(stack, 'Ok?')
      .when(sfn.Condition.stringEquals('$.status', 'SUCCEEDED'), fanout.next(done))
      .otherwise(failed),
  );
  const sm = new sfn.StateMachine(stack, 'Machine', {
    definitionBody: sfn.DefinitionBody.fromChainable(definition),
    timeout: cdk.Duration.minutes(5),
  });

  new cdk.CfnOutput(stack, 'StateMachineArn', { value: sm.stateMachineArn });
  new cdk.CfnOutput(stack, 'QueueUrl', { value: queue.queueUrl });

  if (tf) {
    const ts = terraformStackFor(stack);
    new DataResource(ts, 'MachineFacts', { input: { arn: sm.stateMachineArn, role: sm.role.roleArn, table: table.tableName } });
    new TerraformOutput(ts, 'TableArn', { value: table.tableArn });
  }
  return stack;
}
