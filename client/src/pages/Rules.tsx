import React, { useState, useEffect } from 'react';
import {
  Box,
  Typography,
  Card,
  CardContent,
  Button,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Switch,
  FormControlLabel,
  Alert,
  Chip,
  IconButton,
} from '@mui/material';
import { DataGrid, GridColDef, GridActionsCellItem } from '@mui/x-data-grid';
import { Add as AddIcon, Edit as EditIcon, Delete as DeleteIcon } from '@mui/icons-material';
import { rulesApi } from '../services/api';
import { useNotification } from '../contexts/NotificationContext';

interface Rule {
  id: number;
  name: string;
  description?: string;
  category: string;
  pattern: string;
  flags: string;
  score: number;
  enabled: boolean;
  created_at: string;
  created_by: string;
}

const Rules: React.FC = () => {
  const [rules, setRules] = useState<Rule[]>([]);
  const [loading, setLoading] = useState(true);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<Rule | null>(null);
  const [formData, setFormData] = useState({
    name: '',
    description: '',
    category: 'sql_injection',
    pattern: '',
    flags: 'gi',
    score: 1,
    enabled: true,
  });
  const { showError, showSuccess } = useNotification();

  useEffect(() => {
    loadRules();
  }, []);

  const loadRules = async () => {
    try {
      const response = await rulesApi.getRules();
      setRules(response.rules);
    } catch (error: any) {
      showError('Failed to load rules');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateRule = () => {
    setEditingRule(null);
    setFormData({
      name: '',
      description: '',
      category: 'sql_injection',
      pattern: '',
      flags: 'gi',
      score: 1,
      enabled: true,
    });
    setDialogOpen(true);
  };

  const handleEditRule = (rule: Rule) => {
    setEditingRule(rule);
    setFormData({
      name: rule.name,
      description: rule.description || '',
      category: rule.category,
      pattern: rule.pattern,
      flags: rule.flags,
      score: rule.score,
      enabled: rule.enabled,
    });
    setDialogOpen(true);
  };

  const handleDeleteRule = async (id: number) => {
    if (window.confirm('Are you sure you want to delete this rule?')) {
      try {
        await rulesApi.deleteRule(id);
        showSuccess('Rule deleted successfully');
        loadRules();
      } catch (error: any) {
        showError('Failed to delete rule');
      }
    }
  };

  const handleSaveRule = async () => {
    try {
      if (editingRule) {
        await rulesApi.updateRule(editingRule.id, formData);
        showSuccess('Rule updated successfully');
      } else {
        await rulesApi.createRule(formData);
        showSuccess('Rule created successfully');
      }
      setDialogOpen(false);
      loadRules();
    } catch (error: any) {
      showError('Failed to save rule');
    }
  };

  const columns: GridColDef[] = [
    { field: 'name', headerName: 'Name', width: 200 },
    { field: 'category', headerName: 'Category', width: 150 },
    { field: 'pattern', headerName: 'Pattern', width: 300, flex: 1 },
    { field: 'score', headerName: 'Score', width: 80 },
    {
      field: 'enabled',
      headerName: 'Status',
      width: 100,
      renderCell: (params) => (
        <Chip
          label={params.value ? 'Enabled' : 'Disabled'}
          color={params.value ? 'success' : 'default'}
          size="small"
        />
      ),
    },
    {
      field: 'actions',
      type: 'actions',
      headerName: 'Actions',
      width: 120,
      getActions: (params) => [
        <GridActionsCellItem
          icon={<EditIcon />}
          label="Edit"
          onClick={() => handleEditRule(params.row)}
        />,
        <GridActionsCellItem
          icon={<DeleteIcon />}
          label="Delete"
          onClick={() => handleDeleteRule(params.row.id)}
          showInMenu
        />,
      ],
    },
  ];

  return (
    <Box>
      <Box display="flex" justifyContent="space-between" alignItems="center" mb={3}>
        <Typography variant="h4" fontWeight="bold">
          WAF Rules
        </Typography>
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={handleCreateRule}
        >
          Add Rule
        </Button>
      </Box>

      <Card>
        <CardContent>
          <Box height="600px">
            <DataGrid
              rows={rules}
              columns={columns}
              loading={loading}
              disableRowSelectionOnClick
              pageSizeOptions={[10, 25, 50]}
              initialState={{
                pagination: { paginationModel: { pageSize: 25 } },
              }}
            />
          </Box>
        </CardContent>
      </Card>

      {/* Create/Edit Dialog */}
      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="md" fullWidth>
        <DialogTitle>
          {editingRule ? 'Edit Rule' : 'Create New Rule'}
        </DialogTitle>
        <DialogContent>
          <Box display="flex" flexDirection="column" gap={2} pt={1}>
            <TextField
              label="Rule Name"
              value={formData.name}
              onChange={(e) => setFormData({ ...formData, name: e.target.value })}
              fullWidth
              required
            />
            <TextField
              label="Description"
              value={formData.description}
              onChange={(e) => setFormData({ ...formData, description: e.target.value })}
              fullWidth
              multiline
              rows={2}
            />
            <FormControl fullWidth>
              <InputLabel>Category</InputLabel>
              <Select
                value={formData.category}
                label="Category"
                onChange={(e) => setFormData({ ...formData, category: e.target.value })}
              >
                <MenuItem value="sql_injection">SQL Injection</MenuItem>
                <MenuItem value="xss">XSS</MenuItem>
                <MenuItem value="lfi">Local File Inclusion</MenuItem>
                <MenuItem value="command_injection">Command Injection</MenuItem>
                <MenuItem value="custom">Custom</MenuItem>
              </Select>
            </FormControl>
            <TextField
              label="Regex Pattern"
              value={formData.pattern}
              onChange={(e) => setFormData({ ...formData, pattern: e.target.value })}
              fullWidth
              required
              multiline
              rows={3}
              helperText="Enter a valid JavaScript regular expression"
            />
            <TextField
              label="Regex Flags"
              value={formData.flags}
              onChange={(e) => setFormData({ ...formData, flags: e.target.value })}
              helperText="Common flags: g (global), i (case-insensitive), m (multiline)"
            />
            <TextField
              label="Score"
              type="number"
              value={formData.score}
              onChange={(e) => setFormData({ ...formData, score: parseInt(e.target.value) })}
              inputProps={{ min: 1, max: 10 }}
              helperText="Score weight (1-10). Higher scores increase block likelihood."
            />
            <FormControlLabel
              control={
                <Switch
                  checked={formData.enabled}
                  onChange={(e) => setFormData({ ...formData, enabled: e.target.checked })}
                />
              }
              label="Enable Rule"
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogOpen(false)}>Cancel</Button>
          <Button onClick={handleSaveRule} variant="contained">
            {editingRule ? 'Update' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default Rules;