"""Start the actual release executable in supported MCP CLI mode, without opening a pet."""
import json,subprocess,sys
request=json.dumps(dict(jsonrpc='2.0',id=1,method='initialize',params=dict(protocolVersion='2024-11-05',capabilities={},clientInfo=dict(name='build-smoke',version='1'))))+'\n'
result=subprocess.run([sys.argv[1],'--mcp'],input=request,text=True,capture_output=True,timeout=30)
if result.returncode: raise RuntimeError('Release executable failed to start: '+str(result.returncode)+' '+result.stderr[-1000:])
responses=[]
for line in result.stdout.splitlines():
 try: responses.append(json.loads(line))
 except ValueError: pass
assert any(item.get('id')==1 and item.get('result',{}).get('serverInfo') for item in responses),'MCP initialize response was not received'
print('Release executable startup/MCP smoke test passed.')
