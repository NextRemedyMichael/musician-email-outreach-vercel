/**
 * SpintaxPreviewModal Component
 * 
 * Extracted from EmailCampaigns.js as part of Phase 3B frontend refactor
 * Displays spintax variations with metadata and allows selection
 */

import React from 'react';
import { Modal, Button, message } from 'antd';

const SHOW_SPINTAX_DEBUG_UI = false; // Match parent component setting

const SpintaxPreviewModal = ({
  visible,
  onCancel,
  spintaxPreview,
  spintaxMetadata,
  useSpintaxV2,
  onUseTemplate,
  onSelectVariation,
  form
}) => {
  
  const handleUseTemplate = () => {
    if (spintaxPreview.length > 0) {
      onUseTemplate(spintaxPreview);
      message.success("Spintax template activated! All variations will be saved for random use during email sending.");
      onCancel();
    } else {
      message.error("No Spintax variations found.");
    }
  };

  const handleSelectVariation = (variation) => {
    if (form) {
      form.setFieldsValue({ emailBody: variation });
    }
    onSelectVariation(variation);
    message.success('Email content updated!');
    onCancel();
  };

  return (
    <Modal
      title="Spintax Preview"
      visible={visible}
      onCancel={onCancel}
      width={800}
      footer={[
        <Button key="back" onClick={onCancel}>
          Cancel
        </Button>,
        <Button
          key="submit"
          type="primary"
          onClick={handleUseTemplate}
        >
          Use Spintax Template
        </Button>,
      ]}
    >
      <div>
        {/* Spintax v2 Metadata Display - HIDDEN (metadata still tracked in background) */}
        {SHOW_SPINTAX_DEBUG_UI && useSpintaxV2 && spintaxMetadata && (
          <div style={{ 
            marginBottom: '16px', 
            padding: '12px', 
            backgroundColor: '#e6f7ff', 
            borderRadius: '4px',
            border: '1px solid #91d5ff'
          }}>
            <h4 style={{ marginBottom: '8px', color: '#1890ff' }}>🌀 Spintax v2 Metadata</h4>
            <div style={{ fontSize: '12px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <div><strong>Input Type:</strong> {spintaxMetadata.inputType}</div>
              <div><strong>Generated:</strong> {spintaxMetadata.generatedCount} variations</div>
              <div><strong>Uniqueness:</strong> {Math.round(spintaxMetadata.uniquenessRatio * 100)}%</div>
              <div><strong>Processing Time:</strong> {spintaxMetadata.processingTime}ms</div>
              {spintaxMetadata.validation && (
                <div style={{ gridColumn: '1 / -1' }}>
                  <strong>Validation:</strong> {spintaxMetadata.validation}
                </div>
              )}
            </div>
          </div>
        )}
        
        <div style={{ marginBottom: '20px', padding: '10px', backgroundColor: '#f5f5f5', borderRadius: '4px' }}>
          <h4 style={{ marginBottom: '10px' }}>Two options:</h4>
          <ol style={{ paddingLeft: '20px' }}>
            <li>Click any variation below to use that specific version</li>
            <li>Or click "Use Spintax Template" to get random variations for each recipient</li>
          </ol>
        </div>
        
        {spintaxPreview.map((variation, index) => (
          <div 
            key={index} 
            style={{ 
              marginBottom: '20px', 
              padding: '15px',
              border: '1px solid #e8e8e8',
              borderRadius: '4px',
              position: 'relative'
            }}
          >
            <div style={{ marginBottom: '10px' }}>
              <strong>Variation {index + 1}:</strong>
            </div>
            <div style={{ 
              whiteSpace: 'pre-wrap',
              marginBottom: '10px',
              paddingRight: '80px'
            }}>
              {variation}
            </div>
            <Button
              type="primary"
              size="small"
              style={{
                position: 'absolute',
                right: '15px',
                top: '15px'
              }}
              onClick={() => handleSelectVariation(variation)}
            >
              Click to Use
            </Button>
          </div>
        ))}
      </div>
    </Modal>
  );
};

export default SpintaxPreviewModal;

