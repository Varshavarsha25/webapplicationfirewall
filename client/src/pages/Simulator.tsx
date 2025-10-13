import React, { useState } from 'react';
import {
  Box,
  Typography,
  Card,
  CardContent,
  Button,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Alert,
  Chip,
  Divider,
} from '@mui/material';
import { PlayArrow as PlayIcon, Stop as StopIcon, BugReport as BugIcon } from '@mui/icons-material';
import { testApi } from '../services/api';
import { useNotification } from '../contexts/NotificationContext';

const Simulator: React.FC = () => {
  const [simulationData, setSimulationData] = useState({
    type: 'sql_injection',
    count: 10,
    delay: 100,
  });
  const [customPayload, setCustomPayload] = useState({
    method: 'GET',
    path: '/api/protected',
    query: '{}',
    body: '{}',
    headers: '{}',
  });
  const [results, setResults] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const { showError, showSuccess } = useNotification();

  const handleSimulate = async () => {
    setLoading(true);
    try {
      const response = await testApi.simulate(simulationData);
      setResults(response);
      showSuccess(`Simulation completed: ${response.summary.blocked}/${response.summary.total} blocked`);
    } catch (error: any) {
      showError('Simulation failed');
    } finally {
      setLoading(false);
    }
  };

  const handleTestPayload = async () => {
    setLoading(true);
    try {
      const payload = {
        ...customPayload,
        query: JSON.parse(customPayload.query || '{}'),
        body: customPayload.body ? JSON.parse(customPayload.body) : undefined,
        headers: JSON.parse(customPayload.headers || '{}'),
      };
      const response = await testApi.testPayload(payload);
      setResults(response);
      showSuccess(`Payload test completed: ${response.result.blocked ? 'Blocked' : 'Allowed'}`);
    } catch (error: any) {
      showError('Payload test failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Box sx={{ p: 3 }}>
      <Typography variant="h4" sx={{ mb: 3, fontWeight: 'bold' }}>
        Attack Simulator
      </Typography>

      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
        {/* Attack Simulation and Custom Payload */}
        <Box sx={{ display: 'flex', gap: 3, flexWrap: 'wrap' }}>
          <Box sx={{ flex: '1 1 400px', minWidth: 300 }}>
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2, display: 'flex', alignItems: 'center' }}>
                  <BugIcon sx={{ mr: 1 }} />
                  Attack Simulation
                </Typography>
                
                <Box display="flex" flexDirection="column" gap={2}>
                  <FormControl fullWidth>
                    <InputLabel>Attack Type</InputLabel>
                    <Select
                      value={simulationData.type}
                      label="Attack Type"
                      onChange={(e) => setSimulationData({ ...simulationData, type: e.target.value })}
                    >
                      <MenuItem value="sql_injection">SQL Injection</MenuItem>
                      <MenuItem value="xss">Cross-Site Scripting (XSS)</MenuItem>
                      <MenuItem value="lfi">Local File Inclusion</MenuItem>
                      <MenuItem value="command_injection">Command Injection</MenuItem>
                      <MenuItem value="rate_limit">Rate Limiting Test</MenuItem>
                      <MenuItem value="mixed">Mixed Attacks</MenuItem>
                    </Select>
                  </FormControl>

                  <TextField
                    label="Number of Requests"
                    type="number"
                    value={simulationData.count}
                    onChange={(e) => setSimulationData({ ...simulationData, count: parseInt(e.target.value) })}
                    inputProps={{ min: 1, max: 1000 }}
                  />

                  <TextField
                    label="Delay Between Requests (ms)"
                    type="number"
                    value={simulationData.delay}
                    onChange={(e) => setSimulationData({ ...simulationData, delay: parseInt(e.target.value) })}
                    inputProps={{ min: 0, max: 5000 }}
                  />

                  <Button
                    variant="contained"
                    startIcon={loading ? <StopIcon /> : <PlayIcon />}
                    onClick={handleSimulate}
                    disabled={loading}
                    fullWidth
                  >
                    {loading ? 'Running Simulation...' : 'Start Simulation'}
                  </Button>
                </Box>
              </CardContent>
            </Card>
          </Box>

          {/* Custom Payload Test */}
          <Box sx={{ flex: '1 1 400px', minWidth: 300 }}>
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2 }}>
                  Custom Payload Test
                </Typography>
                
                <Box display="flex" flexDirection="column" gap={2}>
                  <FormControl fullWidth>
                    <InputLabel>HTTP Method</InputLabel>
                    <Select
                      value={customPayload.method}
                      label="HTTP Method"
                      onChange={(e) => setCustomPayload({ ...customPayload, method: e.target.value })}
                    >
                      <MenuItem value="GET">GET</MenuItem>
                      <MenuItem value="POST">POST</MenuItem>
                      <MenuItem value="PUT">PUT</MenuItem>
                      <MenuItem value="DELETE">DELETE</MenuItem>
                    </Select>
                  </FormControl>

                  <TextField
                    label="Path"
                    value={customPayload.path}
                    onChange={(e) => setCustomPayload({ ...customPayload, path: e.target.value })}
                    fullWidth
                  />

                  <TextField
                    label="Query Parameters (JSON)"
                    value={customPayload.query}
                    onChange={(e) => setCustomPayload({ ...customPayload, query: e.target.value })}
                    fullWidth
                    multiline
                    rows={2}
                    placeholder='{"param": "value"}'
                  />

                  <TextField
                    label="Request Body (JSON)"
                    value={customPayload.body}
                    onChange={(e) => setCustomPayload({ ...customPayload, body: e.target.value })}
                    fullWidth
                    multiline
                    rows={2}
                    placeholder='{"key": "value"}'
                  />

                  <TextField
                    label="Headers (JSON)"
                    value={customPayload.headers}
                    onChange={(e) => setCustomPayload({ ...customPayload, headers: e.target.value })}
                    fullWidth
                    multiline
                    rows={2}
                    placeholder='{"User-Agent": "custom"}'
                  />

                  <Button
                    variant="contained"
                    onClick={handleTestPayload}
                    disabled={loading}
                    fullWidth
                  >
                    Test Payload
                  </Button>
                </Box>
              </CardContent>
            </Card>
          </Box>
        </Box>

        {/* Results */}
        {results && (
          <Box>
            <Card>
              <CardContent>
                <Typography variant="h6" sx={{ mb: 2 }}>
                  Test Results
                </Typography>
                
                {results.summary && (
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="subtitle1" sx={{ mb: 1 }}>Summary</Typography>
                    <Box display="flex" gap={2} flexWrap="wrap">
                      <Chip label={`Total: ${results.summary.total}`} />
                      <Chip label={`Blocked: ${results.summary.blocked}`} color="error" />
                      <Chip label={`Allowed: ${results.summary.allowed}`} color="success" />
                      <Chip label={`Block Rate: ${results.summary.blockRate}`} color="info" />
                    </Box>
                  </Box>
                )}

                {results.result && (
                  <Box sx={{ mb: 2 }}>
                    <Typography variant="subtitle1" sx={{ mb: 1 }}>Result</Typography>
                    <Alert severity={results.result.blocked ? 'error' : 'success'}>
                      {results.result.blocked ? 'Request was BLOCKED' : 'Request was ALLOWED'}
                      {results.result.response?.details && (
                        <>
                          <Divider sx={{ my: 1 }} />
                          <Typography variant="body2">
                            Score: {results.result.response.details.score}, 
                            Threshold: {results.result.response.details.threshold}
                          </Typography>
                          {results.result.response.details.matchedRules?.length > 0 && (
                            <Typography variant="body2">
                              Matched Rules: {results.result.response.details.matchedRules.join(', ')}
                            </Typography>
                          )}
                        </>
                      )}
                    </Alert>
                  </Box>
                )}

                {results.results && results.results.length > 0 && (
                  <Box>
                    <Typography variant="subtitle1" sx={{ mb: 1 }}>
                      Detailed Results (First 10)
                    </Typography>
                    <Box maxHeight="300px" overflow="auto">
                      {results.results.slice(0, 10).map((result: any, index: number) => (
                        <Alert 
                          key={index} 
                          severity={result.blocked ? 'error' : 'success'}
                          sx={{ mb: 1 }}
                        >
                          <Typography variant="body2">
                            #{result.attempt}: {result.scenario} - 
                            {result.blocked ? ' BLOCKED' : ' ALLOWED'} 
                            (Status: {result.statusCode})
                          </Typography>
                        </Alert>
                      ))}
                    </Box>
                  </Box>
                )}
              </CardContent>
            </Card>
          </Box>
        )}
      </Box>
    </Box>
  );
};

export default Simulator;