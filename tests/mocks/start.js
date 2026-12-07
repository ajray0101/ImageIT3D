// Start the fake Meshy and OpenAI servers for free end-to-end testing.
//
//   Terminal 1:  npm run mocks
//   Terminal 2 (PowerShell):
//     $env:MESHY_API_BASE="http://localhost:4010/openapi"; $env:MESHY_API_KEY="mock"
//     $env:OPENAI_BASE_URL="http://localhost:4020/v1"; $env:OPENAI_API_KEY="mock"
//     npm start
//   Terminal 2 (Git Bash):
//     MESHY_API_BASE=http://localhost:4010/openapi MESHY_API_KEY=mock OPENAI_BASE_URL=http://localhost:4020/v1 OPENAI_API_KEY=mock npm start
import { createMeshyMock } from "./meshy-mock.js";
import { createOpenAIMock } from "./openai-mock.js";

const MESHY_PORT = Number(process.env.MOCK_MESHY_PORT || 4010), OPENAI_PORT = Number(process.env.MOCK_OPENAI_PORT || 4020);
createMeshyMock().listen(MESHY_PORT, () => console.log(`Mock Meshy  at http://localhost:${MESHY_PORT}/openapi`));
createOpenAIMock().listen(OPENAI_PORT, () => console.log(`Mock OpenAI at http://localhost:${OPENAI_PORT}/v1`));
